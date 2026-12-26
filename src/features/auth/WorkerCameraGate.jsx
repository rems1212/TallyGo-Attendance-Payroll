import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../../components/ui/Icon'
import StatusModal from '../../components/ui/StatusModal'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import {
  enqueueOffline,
  makeOfflineAttendanceId,
  OFFLINE_QUEUE_READ_ERROR_MESSAGE,
  OfflineQueueReadError,
  readOfflineQueue,
} from '../../utils/offlineQueue'
import { getIndiaDate } from '../../utils/date'
import { formatDuration } from '../../utils/payroll'
import { syncOfflineAttendance } from '../../utils/syncOfflineQueue'

function compressSelfie(video) {
  const canvas = document.createElement('canvas')
  const initialWidth = Math.min(720, video.videoWidth)
  let width = initialWidth

  while (width >= 320) {
    canvas.width = width
    canvas.height = Math.round(width * video.videoHeight / video.videoWidth)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Unable to process the selfie.')
    context.translate(canvas.width, 0)
    context.scale(-1, 1)
    context.drawImage(video, 0, 0, canvas.width, canvas.height)

    for (const quality of [0.62, 0.5, 0.4, 0.3]) {
      const selfie = canvas.toDataURL('image/jpeg', quality)
      const payloadLength = selfie.length - selfie.indexOf(',') - 1
      const bytes = Math.ceil(payloadLength * 3 / 4)
      if (bytes <= 50 * 1024) return selfie
    }

    width = Math.floor(width * 0.75)
  }
  throw new Error('Unable to compress the selfie below 50 KB. Please improve lighting and retry.')
}

async function setCameraZoomToMinimum(track) {
  if (typeof track.getCapabilities !== 'function' || typeof track.applyConstraints !== 'function') return true

  try {
    const zoom = track.getCapabilities().zoom
    if (!zoom || !Number.isFinite(zoom.min) || !Number.isFinite(zoom.max) || zoom.min >= zoom.max) return true
    await track.applyConstraints({ advanced: [{ zoom: { exact: zoom.min } }] })
    return true
  } catch {
    return false
  }
}

async function getPosition() {
  if (!navigator.geolocation) throw new Error('Location is not supported on this device.')
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          reject(new Error('Location permission is required to mark attendance.'))
        } else {
          reject(new Error('Unable to get your current location. Please try again outdoors.'))
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  })
}

export default function WorkerCameraGate({ worker, todayAttendance, onAttendanceUpdate }) {
  const navigate = useNavigate()
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraAspectRatio, setCameraAspectRatio] = useState(16 / 9)
  const [attendanceDone, setAttendanceDone] = useState(Boolean(todayAttendance))
  const [clockInDone, setClockInDone] = useState(false)
  const [clockOutSaved, setClockOutSaved] = useState(false)
  const isClockOut = Boolean(todayAttendance || clockInDone)
  const clockOutDone = Boolean(todayAttendance?.check_out_time || clockOutSaved)
  const [error, setError] = useState(() => (
    navigator.mediaDevices?.getUserMedia
      ? ''
      : 'This browser does not support camera capture.'
  ))
  const [notice, setNotice] = useState('')
  const [queueError, setQueueError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const syncQueue = useCallback(async () => {
    try {
      readOfflineQueue()
      setQueueError('')
      if (!navigator.onLine || !isSupabaseConfigured) return
      const result = await syncOfflineAttendance(worker.worker_id)
      if (result.synced) {
        if (result.syncedToday) {
          setAttendanceDone(true)
          setClockInDone(true)
        }
        setNotice('Offline attendance synced successfully.')
      }
    } catch (caughtError) {
      if (caughtError instanceof OfflineQueueReadError) {
        setQueueError(OFFLINE_QUEUE_READ_ERROR_MESSAGE)
      } else {
        setError(caughtError?.message || 'Offline attendance could not be synced yet.')
      }
    }
  }, [worker.worker_id])

  useEffect(() => {
    let active = true
    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            aspectRatio: { ideal: 16 / 9 },
          },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          if (!active) return
          const aspectRatio = videoRef.current.videoWidth / videoRef.current.videoHeight
          if (Number.isFinite(aspectRatio) && aspectRatio > 0) setCameraAspectRatio(aspectRatio)
          const [videoTrack] = stream.getVideoTracks()
          const zoomedOut = videoTrack ? await setCameraZoomToMinimum(videoTrack) : true
          if (!active) return
          if (!zoomedOut) setNotice('Automatic camera zoom-out is unavailable. Move back slightly to show your full face.')
          setCameraReady(true)
        }
      } catch {
        setError('Camera access is required. Allow camera permission and reload.')
      }
    }

    if (navigator.mediaDevices?.getUserMedia) startCamera()

    const syncTimeout = window.setTimeout(syncQueue, 0)
    window.addEventListener('online', syncQueue)
    return () => {
      active = false
      window.clearTimeout(syncTimeout)
      window.removeEventListener('online', syncQueue)
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [syncQueue])

  async function captureAttendance() {
    setError('')
    setNotice('')
    setSubmitting(true)
    try {
      const position = await getPosition()
      if (!cameraReady || !videoRef.current) throw new Error('Camera is not ready yet.')

      const selfie = compressSelfie(videoRef.current)
      const latitude = position.coords.latitude
      const longitude = position.coords.longitude
      const today = getIndiaDate()
      if (isClockOut) {
        if (!navigator.onLine) throw new Error('Clock-out needs an internet connection so overtime can be verified accurately.')
        const token = sessionStorage.getItem('tallygo_worker_token')
        const { data, error: invokeError } = await supabase.functions.invoke('worker-auth', {
          body: { action: 'clock_out', latitude, longitude, selfie },
          headers: { Authorization: `Bearer ${token}` },
        })
        if (invokeError) throw invokeError
        if (!data?.clocked_out) throw new Error('Clock-out could not be confirmed.')
        onAttendanceUpdate(data.today_attendance)
        setNotice(data.auto_clock_out
          ? `Auto Clock-Out • Missed · Worked ${formatDuration(data.worked_minutes)} · Earned ₹${Number(data.earned_amount || 0).toFixed(2)}`
          : `Clock-out saved · Worked ${formatDuration(data.worked_minutes)} · Earned ₹${Number(data.earned_amount || 0).toFixed(2)} · OT ${formatDuration(data.overtime_minutes)} (${Number(data.overtime_amt || 0).toFixed(2)})`)
        setClockOutSaved(true)
        return
      }

      const queueItem = {
        id: makeOfflineAttendanceId(worker.worker_id, today),
        worker_id: worker.worker_id,
        att_date: today,
        latitude,
        longitude,
        selfie,
        pieces_done: 0,
        overtime_amt: 0,
      }

      if (!navigator.onLine) {
        enqueueOffline(queueItem)
        onAttendanceUpdate({
          id: queueItem.id,
          att_date: today,
          check_in_time: new Date().toISOString(),
          check_out_time: null,
          selfie_path: null,
          status: 'present',
        })
        setNotice('You are offline. Attendance is queued and will sync automatically.')
        setAttendanceDone(true)
        setClockInDone(true)
        return
      }

      const token = sessionStorage.getItem('tallygo_worker_token')
      const { data, error: invokeError } = await supabase.functions.invoke('worker-auth', {
        body: {
          action: 'attendance',
          att_date: today,
          latitude,
          longitude,
          selfie,
          pieces_done: 0,
          overtime_amt: 0,
        },
        headers: { Authorization: `Bearer ${token}` },
      })
      if (invokeError) throw invokeError
      if (!data?.attendance_done) throw new Error('Attendance could not be confirmed.')
      if (data.today_attendance) onAttendanceUpdate(data.today_attendance)
      setAttendanceDone(true)
      setClockInDone(true)
      setNotice('Attendance done')
    } catch (caughtError) {
      if (caughtError instanceof OfflineQueueReadError) {
        setQueueError(OFFLINE_QUEUE_READ_ERROR_MESSAGE)
      } else if (caughtError?.context instanceof Response) {
        const response = caughtError.context
        try {
          const payload = await response.clone().json()
          setError(payload.error || 'Attendance could not be saved.')
        } catch {
          setError(caughtError?.message || 'Attendance could not be saved.')
        }
      } else {
        setError(caughtError?.message || 'Attendance could not be saved.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function logout() {
    const token = sessionStorage.getItem('tallygo_worker_token')
    let warning = ''
    try {
      if (token) {
        const { error: revokeError } = await supabase.functions.invoke('worker-auth', {
          body: { action: 'logout' },
          headers: { Authorization: `Bearer ${token}` },
        })
        if (revokeError) throw revokeError
      }
    } catch (caughtError) {
      warning = caughtError?.message || 'The server session could not be revoked.'
    } finally {
      sessionStorage.removeItem('tallygo_worker_token')
      navigate('/staff/login', {
        replace: true,
        state: warning ? { logoutWarning: warning } : undefined,
      })
    }
  }

  return (
    <main className="worker-camera-page min-h-screen min-w-0 bg-canvas p-3 sm:p-8">
      <section className="mx-auto w-full max-w-xl min-w-0 rounded-card border border-slate-200 bg-white p-3 shadow-card sm:p-6">
        <div className="mb-5">
          <p className="text-xs font-semibold text-slate-500">{clockOutDone ? 'Attendance complete at' : isClockOut ? 'Clock out at' : 'Clock in at'}</p>
          <h1 className="mt-1 break-words font-heading text-xl font-bold text-obsidian [overflow-wrap:anywhere]">{worker.shop_name}</h1>
          {isClockOut && <p className="mt-1 text-xs text-slate-500">Clock-out location is recorded for the attendance log; no distance limit applies.</p>}
        </div>
        {queueError && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
            <p>{queueError}</p>
            <button type="button" className="shrink-0 font-bold underline" onClick={() => setQueueError('')}>Dismiss</button>
          </div>
        )}
        <video ref={videoRef} muted playsInline style={{ aspectRatio: cameraAspectRatio }} className="worker-camera-preview block h-auto max-h-[min(48dvh,640px)] w-full rounded-control bg-canvas object-contain sm:max-h-[min(52dvh,640px)]" />
        <div className="mt-5 grid gap-3">
          <button type="button" className="btn-primary w-full" onClick={captureAttendance} disabled={submitting || !cameraReady || (isClockOut && clockOutDone)}>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Icon name="camera" size={16} />
              <span className="text-[11px] sm:text-sm">{submitting ? 'Saving attendance...' : clockOutDone ? 'Clock-Out Complete' : isClockOut ? 'Clock Out with Photo' : 'Capture Clock-In'}</span>
            </span>
          </button>
          <button
            type="button"
            className="btn-secondary w-full"
            onClick={() => navigate('/staff/dashboard', { replace: true })}
            disabled={!attendanceDone}
          >
            Go to Dashboard
          </button>
          <button type="button" className="min-h-9 w-full text-sm font-semibold text-slate-600" onClick={logout}>
            Cancel / Logout
          </button>
        </div>
      </section>
      <StatusModal open={Boolean(error)} type="error" title="Attendance could not be completed" message={error} onClose={() => setError('')} actionLabel="Try again" supportLabel="Clock-in failed? Tap for Help" errorCode="WORKER_ATTENDANCE_FAILED" orgName={worker.shop_name} />
      <StatusModal open={Boolean(notice)} type="success" title="Attendance updated" message={notice} onClose={() => setNotice('')} actionLabel="Continue" />
    </main>
  )
}
