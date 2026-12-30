
import { useState, useRef, useEffect } from 'react'
import { TalkingAvatarView } from '@interviewflowai/talking-avatar/react'
import { AVATARS } from '@interviewflowai/talking-avatar'
import './InterviewRoom.css'

const API_URL = 'http://127.0.0.1:8000'
const INPUT_SAMPLE_RATE = 16000
const OUTPUT_SAMPLE_RATE = 24000
const FACE_LANDMARKER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
const FACE_LANDMARKER_WASM =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/wasm'
const CAMERA_INTERRUPTION_GRACE_MS = 1200
const FACE_OUT_OF_FRAME_GRACE_MS = 2500
const HEAD_POSE_GRACE_MS = 4000
const HEAD_POSE_TOLERANCE = 0.4
const FACE_REMINDER_COOLDOWN_MS = 30000

// VAD settings
const SPEECH_THRESHOLD = 0.025
const SPEECH_FRAMES_REQUIRED = 2
const SILENCE_FRAMES_REQUIRED = 6

function downsampleAudio(buffer, inputRate, outputRate) {
  if (inputRate === outputRate) return buffer

  const ratio = inputRate / outputRate
  const newLength = Math.floor(buffer.length / ratio)
  const result = new Float32Array(newLength)

  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(Math.floor((i + 1) * ratio), buffer.length)
    let sum = 0

    for (let j = start; j < end; j++) sum += buffer[j]
    result[i] = sum / Math.max(1, end - start)
  }

  return result
}

function floatTo16BitPCM(buffer) {
  const pcm = new Int16Array(buffer.length)

  for (let i = 0; i < buffer.length; i++) {
    const sample = Math.max(-1, Math.min(1, buffer[i]))
    pcm[i] = sample < 0 ? sample * 32768 : sample * 32767
  }

  return pcm
}

function pcmToBase64(pcm) {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let binary = ''

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }

  return btoa(binary)
}

function base64ToPCM(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }

  const usableLength = bytes.length - (bytes.length % 2)

  return new Int16Array(
    bytes.buffer,
    bytes.byteOffset,
    usableLength / 2
  )
}

function InterviewRoom({
  interviewDetails,
  accessToken,
  sessionId,
  questions,
  onEndInterview
}) {
  const [showEndConfirmation, setShowEndConfirmation] = useState(false)

  const [cameraStream, setCameraStream] = useState(null)
  const [cameraError, setCameraError] = useState('')
  const [isCameraStarting, setIsCameraStarting] = useState(false)
  const [cameraStatus, setCameraStatus] = useState('unavailable')
  const [cameraRecoveryReady, setCameraRecoveryReady] = useState(false)
  const [interviewState, setInterviewState] = useState('READY')
  const [faceReminder, setFaceReminder] = useState('')
  const [faceMonitoringStatus, setFaceMonitoringStatus] = useState('waiting')

  const [micStream, setMicStream] = useState(null)
  const [micError, setMicError] = useState('')
  const [isMicStarting, setIsMicStarting] = useState(false)

  const [connectionStatus, setConnectionStatus] = useState('Connecting...')
  const [isConnected, setIsConnected] = useState(false)
  const [connectionError, setConnectionError] = useState('')
  const [isAiSpeaking, setIsAiSpeaking] = useState(false)
  const [isSpeakerEnabled, setIsSpeakerEnabled] = useState(true)

  const [isCandidateSpeaking, setIsCandidateSpeaking] = useState(false)

  // Visible transcript
  const [transcript, setTranscript] = useState('')

  // Separate transcript preserved for final interview report
  const [reportTranscript, setReportTranscript] = useState('')
  const reportTranscriptRef = useRef('')

  const [speechError, setSpeechError] = useState('')

  // Stream passed to the Talking Avatar SDK
  const [avatarAudioStream, setAvatarAudioStream] = useState(null)

  const videoRef = useRef(null)
  const socketRef = useRef(null)
  const endAckRef = useRef(null)

  const cameraStreamRef = useRef(null)
  const micStreamRef = useRef(null)
  const cameraAvailableRef = useRef(false)
  const cameraStartingRef = useRef(false)
  const interviewStateRef = useRef('READY')
  const cameraPausedRef = useRef(false)
  const cameraMuteTimerRef = useRef(null)
  const cameraResumeTimerRef = useRef(null)
  const resumeMicrophoneAfterCameraRef = useRef(false)
  const cameraActionsRef = useRef(null)
  const runtimeActionsRef = useRef({})
  const faceLandmarkerRef = useRef(null)
  const faceReminderRef = useRef('')

  const captureContextRef = useRef(null)
  const playbackContextRef = useRef(null)

  const processorRef = useRef(null)
  const sourceRef = useRef(null)
  const silentGainRef = useRef(null)
  const playbackGainRef = useRef(null)

  // Avatar audio routing
  const avatarAudioDestinationRef = useRef(null)
  const avatarAudioStreamRef = useRef(null)

  const playbackSourcesRef = useRef(new Set())
  const nextPlayTimeRef = useRef(0)

  const isSpeakerEnabledRef = useRef(true)
  const isEndingRef = useRef(false)
  const isConnectedRef = useRef(false)

  // Voice activity detection refs
  const speechFrameCountRef = useRef(0)
  const silenceFrameCountRef = useRef(0)
  const isCandidateSpeakingRef = useRef(false)

  const updateInterviewState = state => {
    interviewStateRef.current = state
    setInterviewState(state)
  }

  const sendCameraControl = type => {
    const socket = socketRef.current

    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type }))
      return true
    }

    return false
  }

  const hasActiveCamera = () => {
    const stream = cameraStreamRef.current
    const track = stream?.getVideoTracks()[0]

    return Boolean(
      stream?.active
      && track
      && track.readyState === 'live'
      && track.enabled
      && !track.muted
    )
  }

  const pauseInterviewForCamera = (
    message,
    status = 'unavailable',
    releaseStream = false
  ) => {
    const wasCameraAvailable = cameraAvailableRef.current
    cameraAvailableRef.current = false
    setCameraStatus(status)
    setCameraError(message)
    setCameraRecoveryReady(false)
    setFaceReminder('')
    faceReminderRef.current = ''
    setFaceMonitoringStatus('waiting')

    const currentState = interviewStateRef.current
    if (
      isEndingRef.current
      || currentState === 'COMPLETED'
    ) {
      return
    }

    if (wasCameraAvailable && !cameraPausedRef.current) {
      cameraPausedRef.current = true
      sendCameraControl('camera_pause')
    }

    if (wasCameraAvailable && currentState === 'READY') {
      updateInterviewState('CAMERA_PAUSED')
    }

    if (
      currentState === 'ACTIVE'
      || currentState === 'RESUMING'
      || currentState === 'CAMERA_PAUSED'
    ) {
      resumeMicrophoneAfterCameraRef.current =
        resumeMicrophoneAfterCameraRef.current || Boolean(micStreamRef.current)
      updateInterviewState('CAMERA_PAUSED')
      runtimeActionsRef.current.stopMicrophone?.()
      runtimeActionsRef.current.stopGeminiPlayback?.()
    }

    if (releaseStream) {
      const stream = cameraStreamRef.current
      cameraStreamRef.current = null
      setCameraStream(null)
      stream?.getTracks().forEach(track => track.stop())
    }
  }

  const activateCameraStream = stream => {
    const track = stream?.getVideoTracks()[0]
    if (
      !stream?.active
      || !track
      || track.readyState !== 'live'
      || !track.enabled
      || track.muted
    ) {
      pauseInterviewForCamera(
        'Camera is not providing video. Please reconnect it.'
      )
      return false
    }

    cameraAvailableRef.current = true
    setCameraStatus('active')
    setCameraError('')
    setFaceMonitoringStatus('loading')

    if (
      cameraPausedRef.current
      || interviewStateRef.current === 'CAMERA_PAUSED'
    ) {
      cameraPausedRef.current = true
      updateInterviewState('CAMERA_PAUSED')
      setCameraRecoveryReady(true)
    } else if (interviewStateRef.current === 'READY') {
      if (isConnectedRef.current) {
        sendCameraControl('camera_resume')
      }
    }

    return true
  }

  // Add conversation entry to both transcripts.
  // The ref updates synchronously for reliable final capture.
  const appendTranscriptEntry = entry => {
    reportTranscriptRef.current =
      reportTranscriptRef.current
        ? reportTranscriptRef.current + '\n\n' + entry
        : entry

    setReportTranscript(reportTranscriptRef.current)

    setTranscript(previous =>
      previous ? previous + '\n\n' + entry : entry
    )
  }

  // Camera preview
  useEffect(() => {
    const video = videoRef.current

    if (video && cameraStream) {
      video.srcObject = cameraStream

      video.play().catch(error => {
        console.error('Video preview error:', error)
        setCameraError('Camera started, but preview could not play.')
      })
    }

    return () => {
      if (video) video.srcObject = null
    }
  }, [cameraStream])

  useEffect(() => {
    const stream = cameraStream
    const track = stream?.getVideoTracks()[0]
    if (!stream || !track) return

    const handleEnded = () => {
      cameraActionsRef.current.pause(
        'Camera disconnected. Reconnect your camera to continue.',
        'unavailable',
        true
      )
    }

    const handleMute = () => {
      cameraActionsRef.current.pause(
        'Camera signal interrupted. Please check your camera connection.',
        'warning'
      )

      window.clearTimeout(cameraMuteTimerRef.current)
      cameraMuteTimerRef.current = window.setTimeout(() => {
        if (track.muted && track.readyState === 'live') {
          setCameraStatus('unavailable')
        }
      }, CAMERA_INTERRUPTION_GRACE_MS)
    }

    const handleUnmute = () => {
      window.clearTimeout(cameraMuteTimerRef.current)
      cameraActionsRef.current.activate(stream)
    }

    const handleDeviceChange = async () => {
      const deviceId = track.getSettings().deviceId
      if (!deviceId) return

      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        const cameraStillPresent = devices.some(
          device => device.kind === 'videoinput' && device.deviceId === deviceId
        )

        if (!cameraStillPresent) {
          cameraActionsRef.current.pause(
            'Camera disconnected. Reconnect your camera to continue.',
            'unavailable',
            true
          )
        }
      } catch (error) {
        console.warn('Unable to verify camera devices:', error)
      }
    }

    const monitorTimer = window.setInterval(() => {
      if (
        track.readyState !== 'live'
        || !track.enabled
        || !stream.active
      ) {
        handleEnded()
      }
    }, 500)

    track.addEventListener('ended', handleEnded)
    track.addEventListener('mute', handleMute)
    track.addEventListener('unmute', handleUnmute)
    navigator.mediaDevices?.addEventListener?.(
      'devicechange',
      handleDeviceChange
    )

    return () => {
      window.clearInterval(monitorTimer)
      window.clearTimeout(cameraMuteTimerRef.current)
      track.removeEventListener('ended', handleEnded)
      track.removeEventListener('mute', handleMute)
      track.removeEventListener('unmute', handleUnmute)
      navigator.mediaDevices?.removeEventListener?.(
        'devicechange',
        handleDeviceChange
      )
    }
  }, [cameraStream])

  useEffect(() => {
    if (!navigator.permissions?.query) return

    let permissionStatus
    let handlePermissionChange
    let disposed = false

    navigator.permissions
      .query({ name: 'camera' })
      .then(status => {
        if (disposed) return
        permissionStatus = status

        handlePermissionChange = () => {
          if (
            permissionStatus.state === 'denied'
            && cameraAvailableRef.current
          ) {
            cameraActionsRef.current.pause(
              'Camera permission was revoked. Allow camera access to continue.',
              'unavailable',
              true
            )
          }
        }

        permissionStatus.addEventListener('change', handlePermissionChange)
      })
      .catch(error => {
        console.info('Camera permission status is not available:', error)
      })

    return () => {
      disposed = true
      if (permissionStatus && handlePermissionChange) {
        permissionStatus.removeEventListener('change', handlePermissionChange)
      }
    }
  }, [])

  useEffect(() => {
    if (!cameraStream || cameraStatus !== 'active') {
      return
    }

    let disposed = false
    let monitorTimer
    let landmarker
    let missingFaceSince = null
    let unusualPoseSince = null
    let poseBaseline = null
    let lastReminderAt = 0

    const showFaceReminder = () => {
      const now = Date.now()
      if (now - lastReminderAt < FACE_REMINDER_COOLDOWN_MS) return

      lastReminderAt = now
      faceReminderRef.current =
        'Please keep your face comfortably visible in the camera.'
      setFaceReminder(faceReminderRef.current)
    }

    const clearFaceReminder = () => {
      faceReminderRef.current = ''
      setFaceReminder('')
    }

    const monitorFrame = () => {
      if (disposed) return

      const video = videoRef.current
      if (
        !cameraAvailableRef.current
        || !video
        || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
        || !video.videoWidth
      ) {
        monitorTimer = window.setTimeout(monitorFrame, 700)
        return
      }

      try {
        const result = landmarker.detectForVideo(video, performance.now())
        const landmarks = result.faceLandmarks?.[0]

        if (!landmarks || landmarks.length <= 263) {
          if (missingFaceSince === null) missingFaceSince = Date.now()
          unusualPoseSince = null

          if (Date.now() - missingFaceSince >= FACE_OUT_OF_FRAME_GRACE_MS) {
            showFaceReminder()
          }
        } else {
          missingFaceSince = null

          const leftEye = landmarks[33]
          const rightEye = landmarks[263]
          const nose = landmarks[1]
          const eyeSpan = Math.max(
            Math.abs(rightEye.x - leftEye.x),
            0.01
          )
          const yaw = (
            nose.x - (leftEye.x + rightEye.x) / 2
          ) / eyeSpan
          const pitch = (
            nose.y - (leftEye.y + rightEye.y) / 2
          ) / eyeSpan

          if (!poseBaseline) {
            poseBaseline = { yaw, pitch }
          }

          const poseChanged = (
            Math.abs(yaw - poseBaseline.yaw) > HEAD_POSE_TOLERANCE
            || Math.abs(pitch - poseBaseline.pitch) > HEAD_POSE_TOLERANCE
          )

          if (poseChanged) {
            if (unusualPoseSince === null) unusualPoseSince = Date.now()

            if (Date.now() - unusualPoseSince >= HEAD_POSE_GRACE_MS) {
              showFaceReminder()
            }
          } else {
            unusualPoseSince = null
            clearFaceReminder()
          }
        }
      } catch (error) {
        console.warn('Local face monitoring stopped:', error)
        setFaceMonitoringStatus('unavailable')
        if (faceLandmarkerRef.current === landmarker) {
          faceLandmarkerRef.current = null
        }
        landmarker.close()
        return
      }

      monitorTimer = window.setTimeout(monitorFrame, 700)
    }

    const initializeFaceMonitoring = async () => {
      try {
        const { FaceLandmarker, FilesetResolver } =
          await import('@mediapipe/tasks-vision')
        const vision = await FilesetResolver.forVisionTasks(
          FACE_LANDMARKER_WASM
        )
        landmarker = await FaceLandmarker.createFromModelPath(
          vision,
          FACE_LANDMARKER_MODEL
        )
        await landmarker.setOptions({
          runningMode: 'VIDEO',
          numFaces: 1,
          minFaceDetectionConfidence: 0.6,
          minTrackingConfidence: 0.6
        })

        if (disposed) {
          landmarker.close()
          return
        }

        faceLandmarkerRef.current = landmarker
        setFaceMonitoringStatus('active')
        monitorFrame()
      } catch (error) {
        if (disposed) return
        console.warn('Local face monitoring is unavailable:', error)
        setFaceMonitoringStatus('unavailable')
        landmarker?.close()
      }
    }

    void initializeFaceMonitoring()

    return () => {
      disposed = true
      window.clearTimeout(monitorTimer)
      if (faceLandmarkerRef.current === landmarker) {
        faceLandmarkerRef.current = null
      }
      landmarker?.close()
    }
  }, [cameraStream, cameraStatus])

  // WebSocket connection
  useEffect(() => {
    if (!accessToken || !sessionId) {
      setConnectionError('Missing authentication token or session ID.')
      setConnectionStatus('Connection unavailable')
      return
    }

    let socket

    try {
      socket = new WebSocket(
        `ws://127.0.0.1:8000/live-interview/ws/${sessionId}`
      )

      socketRef.current = socket
      setConnectionStatus('Connecting to Gemini Live...')
      setIsConnected(false)
      isConnectedRef.current = false

      socket.onopen = () => {
        socket.send(JSON.stringify({
          token: accessToken,
          camera_active: hasActiveCamera()
        }))
        setConnectionStatus('Authenticating...')
      }

      socket.onmessage = async event => {
        try {
          const message = JSON.parse(event.data)

          if (message.type === 'ended' && endAckRef.current) {
            endAckRef.current()
          }

          if (message.type === 'status') {
            setConnectionStatus(message.message)

            if (message.message.startsWith('Gemini Live connected.')) {
              isConnectedRef.current = true
              setIsConnected(true)

              if (
                hasActiveCamera()
                && interviewStateRef.current === 'READY'
                && !cameraPausedRef.current
              ) {
                sendCameraControl('camera_resume')
              }
            }

            if (
              message.message === 'Connected to Gemini Live.' ||
              message.message === 'Connected to Gemini Live'
            ) {
              isConnectedRef.current = true
              setIsConnected(true)
              setConnectionError('')
              if (hasActiveCamera()) {
                updateInterviewState('ACTIVE')
              }
            }
          }

          if (message.type === 'camera_paused') {
            cameraPausedRef.current = true
            resumeMicrophoneAfterCameraRef.current =
              resumeMicrophoneAfterCameraRef.current || Boolean(micStreamRef.current)

            if (interviewStateRef.current === 'ACTIVE') {
              updateInterviewState('CAMERA_PAUSED')
            }

            runtimeActionsRef.current.stopMicrophone?.()
            runtimeActionsRef.current.stopGeminiPlayback?.()
          }

          if (message.type === 'camera_resumed') {
            window.clearTimeout(cameraResumeTimerRef.current)

            if (!hasActiveCamera()) {
              pauseInterviewForCamera(
                'Camera is not providing video. Please reconnect it.'
              )
              return
            }

            cameraPausedRef.current = false
            setCameraRecoveryReady(false)
            setCameraStatus('active')
            setCameraError('')
            setConnectionStatus('Connected to Gemini Live.')
            setConnectionError('')
            isConnectedRef.current = true
            setIsConnected(true)
            updateInterviewState('ACTIVE')

            if (resumeMicrophoneAfterCameraRef.current) {
              resumeMicrophoneAfterCameraRef.current = false
              void runtimeActionsRef.current.startMicrophone?.()
            }
          }

          if (message.type === 'error') {
            setConnectionError(message.message || 'Gemini connection error.')
            setConnectionStatus('Connection error')
            setIsConnected(false)
          }

          if (
            message.type === 'audio'
            && interviewStateRef.current !== 'CAMERA_PAUSED'
            && cameraAvailableRef.current
          ) {
            await runtimeActionsRef.current.playGeminiAudio?.(message.data)
          }

          // Save candidate speech
          if (message.type === 'input_transcript' && message.text) {
            appendTranscriptEntry('You: ' + message.text)
          }

          // Save AI interviewer speech
          if (message.type === 'output_transcript' && message.text) {
            appendTranscriptEntry('Alexandra: ' + message.text)
          }

          if (message.type === 'interrupted') {
            runtimeActionsRef.current.stopGeminiPlayback?.()
          }
        } catch (error) {
          console.error('WebSocket message error:', error)
          setConnectionError('Unable to process Gemini response.')
        }
      }

      socket.onerror = error => {
        console.error('WebSocket error:', error)
        setConnectionError('Unable to connect to the live interview server.')
        setConnectionStatus('Connection failed')
        setIsConnected(false)
        isConnectedRef.current = false
      }

      socket.onclose = () => {
        setIsConnected(false)
        isConnectedRef.current = false

        if (!isEndingRef.current) {
          setConnectionStatus('Connection closed')
        }
      }
    } catch (error) {
      console.error('WebSocket setup error:', error)
      setConnectionError('Unable to initialize WebSocket.')
      setConnectionStatus('Connection failed')
    }

    return () => {
      if (
        socket &&
        (socket.readyState === WebSocket.CONNECTING ||
          socket.readyState === WebSocket.OPEN)
      ) {
        socket.close()
      }

      if (socketRef.current === socket) {
        socketRef.current = null
      }
    }
  }, [accessToken, sessionId])

  // Start camera
  const startCamera = async () => {
    setCameraError('')

    if (cameraStartingRef.current) return

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera API unavailable. Open the app using localhost or HTTPS.'
      )
      return
    }

    try {
      cameraStartingRef.current = true
      setIsCameraStarting(true)
      setCameraStatus('warning')

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user'
        },
        audio: false
      })

      const previousStream = cameraStreamRef.current
      if (previousStream && previousStream !== stream) {
        previousStream.getTracks().forEach(track => track.stop())
      }

      cameraStreamRef.current = stream
      setCameraStream(stream)
      activateCameraStream(stream)
    } catch (error) {
      console.error('Camera error:', error)
      cameraAvailableRef.current = false
      setCameraStatus('unavailable')

      if (
        error.name === 'NotAllowedError' ||
        error.name === 'PermissionDeniedError'
      ) {
        setCameraError('Camera permission denied. Allow camera access in browser settings.')
      } else if (error.name === 'NotFoundError') {
        setCameraError('No camera detected on this device.')
      } else if (error.name === 'NotReadableError') {
        setCameraError('Camera is busy. Close other apps using the camera.')
      } else {
        setCameraError(error.message || 'Unable to access camera.')
      }
    } finally {
      cameraStartingRef.current = false
      setIsCameraStarting(false)
    }
  }

  // Stop camera
  const stopCamera = () => {
    const stream = cameraStreamRef.current
    if (!stream) return

    pauseInterviewForCamera(
      'Camera is turned OFF. Please turn ON your camera to continue.'
    )
    cameraStreamRef.current = null
    setCameraStream(null)
    setCameraStatus('unavailable')
    stream.getTracks().forEach(track => track.stop())
  }

  // Initialize Gemini audio routing for the Talking Avatar
  const initializeAvatarAudio = audioContext => {
    if (avatarAudioDestinationRef.current) {
      return avatarAudioDestinationRef.current
    }

    const destination = audioContext.createMediaStreamDestination()

    const gain = audioContext.createGain()
    gain.gain.value = isSpeakerEnabledRef.current ? 1 : 0

    gain.connect(destination)

    playbackGainRef.current = gain
    avatarAudioDestinationRef.current = destination
    avatarAudioStreamRef.current = destination.stream

    setAvatarAudioStream(destination.stream)

    return destination
  }

  // Play Gemini audio through the Talking Avatar
  const playGeminiAudio = async base64Audio => {
    try {
      if (!base64Audio) return

      let audioContext = playbackContextRef.current

      if (!audioContext || audioContext.state === 'closed') {
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext

        audioContext = new AudioContextClass({
          sampleRate: OUTPUT_SAMPLE_RATE
        })

        playbackContextRef.current = audioContext
        initializeAvatarAudio(audioContext)
      } else if (!avatarAudioDestinationRef.current) {
        initializeAvatarAudio(audioContext)
      }

      if (audioContext.state === 'suspended') {
        await audioContext.resume()
      }

      const pcm = base64ToPCM(base64Audio)
      if (!pcm.length) return

      const floatAudio = new Float32Array(pcm.length)

      for (let i = 0; i < pcm.length; i++) {
        floatAudio[i] = pcm[i] / 32768
      }

      const audioBuffer = audioContext.createBuffer(
        1,
        floatAudio.length,
        OUTPUT_SAMPLE_RATE
      )

      audioBuffer.copyToChannel(floatAudio, 0)

      const audioSource = audioContext.createBufferSource()
      audioSource.buffer = audioBuffer

      audioSource.connect(playbackGainRef.current)

      const startTime = Math.max(
        audioContext.currentTime,
        nextPlayTimeRef.current
      )

      audioSource.start(startTime)
      nextPlayTimeRef.current = startTime + audioBuffer.duration

      playbackSourcesRef.current.add(audioSource)
      setIsAiSpeaking(true)

      audioSource.onended = () => {
        playbackSourcesRef.current.delete(audioSource)

        if (!playbackSourcesRef.current.size) {
          setIsAiSpeaking(false)
        }
      }
    } catch (error) {
      console.error('Gemini avatar audio error:', error)
      setSpeechError('Unable to play Alexandra audio through the avatar.')
    }
  }

  // Stop Gemini playback
  const stopGeminiPlayback = () => {
    playbackSourcesRef.current.forEach(source => {
      try {
        source.stop()
      } catch {}
    })

    playbackSourcesRef.current.clear()

    if (playbackContextRef.current) {
      nextPlayTimeRef.current = playbackContextRef.current.currentTime
    }

    setIsAiSpeaking(false)
  }

  // Reset voice detection
  const resetVoiceDetection = () => {
    speechFrameCountRef.current = 0
    silenceFrameCountRef.current = 0
    isCandidateSpeakingRef.current = false
    setIsCandidateSpeaking(false)
  }

  // Detect candidate speech from microphone audio
  const detectCandidateSpeech = input => {
    let sum = 0

    for (let i = 0; i < input.length; i++) {
      sum += input[i] * input[i]
    }

    const rms = Math.sqrt(sum / input.length)

    if (rms > SPEECH_THRESHOLD) {
      speechFrameCountRef.current += 1
      silenceFrameCountRef.current = 0

      if (
        speechFrameCountRef.current >= SPEECH_FRAMES_REQUIRED &&
        !isCandidateSpeakingRef.current
      ) {
        isCandidateSpeakingRef.current = true
        setIsCandidateSpeaking(true)
      }
    } else {
      silenceFrameCountRef.current += 1
      speechFrameCountRef.current = 0

      if (
        silenceFrameCountRef.current >= SILENCE_FRAMES_REQUIRED &&
        isCandidateSpeakingRef.current
      ) {
        isCandidateSpeakingRef.current = false
        setIsCandidateSpeaking(false)
      }
    }
  }

  // Start microphone
  const startMicrophone = async () => {
    setMicError('')
    setSpeechError('')

    if (
      !cameraAvailableRef.current
      || interviewStateRef.current !== 'ACTIVE'
    ) {
      setMicError(
        'Turn on your camera and resume the interview before enabling the microphone.'
      )
      return
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone access is not supported.')
      return
    }

    const socket = socketRef.current

    if (!socket || socket.readyState !== WebSocket.OPEN || !isConnected) {
      setMicError('Gemini Live is not connected yet. Please wait and try again.')
      return
    }

    try {
      setIsMicStarting(true)

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      })

      if (
        !cameraAvailableRef.current
        || interviewStateRef.current !== 'ACTIVE'
      ) {
        stream.getTracks().forEach(track => track.stop())
        return
      }

      micStreamRef.current = stream
      setMicStream(stream)

      resetVoiceDetection()

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext

      const captureContext = new AudioContextClass({
        sampleRate: INPUT_SAMPLE_RATE
      })

      await captureContext.resume()
      captureContextRef.current = captureContext

      if (playbackContextRef.current) {
        await playbackContextRef.current.resume()
      }

      const audioSource = captureContext.createMediaStreamSource(stream)
      const processor = captureContext.createScriptProcessor(4096, 1, 1)

      const silentGain = captureContext.createGain()
      silentGain.gain.value = 0

      processor.onaudioprocess = event => {
        const activeSocket = socketRef.current

        if (
          interviewStateRef.current !== 'ACTIVE'
          || !cameraAvailableRef.current
          || !activeSocket
          || activeSocket.readyState !== WebSocket.OPEN
        ) {
          return
        }

        const input = event.inputBuffer.getChannelData(0)

        detectCandidateSpeech(input)

        const resampled = downsampleAudio(
          input,
          captureContext.sampleRate,
          INPUT_SAMPLE_RATE
        )

        const pcm = floatTo16BitPCM(resampled)
        const base64Audio = pcmToBase64(pcm)

        if (base64Audio) {
          activeSocket.send(JSON.stringify({
            type: 'audio',
            data: base64Audio
          }))
        }
      }

      audioSource.connect(processor)
      processor.connect(silentGain)
      silentGain.connect(captureContext.destination)

      sourceRef.current = audioSource
      processorRef.current = processor
      silentGainRef.current = silentGain
    } catch (error) {
      console.error('Microphone error:', error)

      setMicError(
        error.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : error.message || 'Unable to start microphone.'
      )

      stopMicrophone()
    } finally {
      setIsMicStarting(false)
    }
  }

  // Stop microphone
  const stopMicrophone = () => {
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null
      processorRef.current.disconnect()
      processorRef.current = null
    }

    sourceRef.current?.disconnect()
    sourceRef.current = null

    silentGainRef.current?.disconnect()
    silentGainRef.current = null

    micStreamRef.current?.getTracks().forEach(track => track.stop())
    micStreamRef.current = null

    if (captureContextRef.current) {
      captureContextRef.current.close().catch(console.error)
      captureContextRef.current = null
    }

    resetVoiceDetection()
    setMicStream(null)
  }

  useEffect(() => {
    cameraActionsRef.current = {
      pause: pauseInterviewForCamera,
      activate: activateCameraStream
    }
    runtimeActionsRef.current = {
      startMicrophone,
      stopMicrophone,
      playGeminiAudio,
      stopGeminiPlayback
    }
  })

  const resumeInterview = async () => {
    if (
      interviewStateRef.current !== 'CAMERA_PAUSED'
      || !cameraRecoveryReady
      || isCameraStarting
    ) {
      return
    }

    const video = videoRef.current
    if (video && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      try {
        await video.play()
      } catch (error) {
        console.warn('Camera preview is not ready to resume:', error)
      }
    }

    if (
      !hasActiveCamera()
      || (video && (
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
        || !video.videoWidth
      ))
    ) {
      setCameraError(
        'Camera is connected but the video preview is not ready yet. Try again in a moment.'
      )
      return
    }

    updateInterviewState('RESUMING')
    setCameraError('')

    if (!sendCameraControl('camera_resume')) {
      updateInterviewState('CAMERA_PAUSED')
      setConnectionError(
        'The interview connection is unavailable. Reconnect before resuming.'
      )
      return
    }

    cameraResumeTimerRef.current = window.setTimeout(() => {
      if (interviewStateRef.current === 'RESUMING') {
        updateInterviewState('CAMERA_PAUSED')
        setCameraError(
          'The interview could not resume yet. Please try again.'
        )
      }
    }, 8000)
  }

  // Speaker On / Off
  const toggleSpeaker = async () => {
    const nextValue = !isSpeakerEnabled

    setIsSpeakerEnabled(nextValue)
    isSpeakerEnabledRef.current = nextValue

    if (playbackGainRef.current) {
      playbackGainRef.current.gain.value = nextValue ? 1 : 0
    }

    if (nextValue && playbackContextRef.current?.state === 'suspended') {
      await playbackContextRef.current.resume()
    }
  }

  // Clear only the visible transcript.
  // The report transcript remains untouched.
  const clearTranscript = () => {
    setTranscript('')
    setSpeechError('')
  }

  // End interview
  const confirmEndInterview = async () => {
    if (isEndingRef.current) return

    isEndingRef.current = true
    updateInterviewState('COMPLETED')
    cameraPausedRef.current = false
    window.clearTimeout(cameraResumeTimerRef.current)
    window.clearTimeout(cameraMuteTimerRef.current)

    setShowEndConfirmation(false)
    setConnectionStatus('Ending interview...')

    stopMicrophone()
    stopCamera()
    stopGeminiPlayback()

    const socket = socketRef.current

    if (socket && socket.readyState === WebSocket.OPEN) {
      const endAcknowledged = new Promise(resolve => {
        const timeoutId = window.setTimeout(() => {
          endAckRef.current = null
          resolve(false)
        }, 16000)

        endAckRef.current = () => {
          window.clearTimeout(timeoutId)
          endAckRef.current = null
          resolve(true)
        }
      })

      socket.send(JSON.stringify({ type: 'end' }))
      const acknowledged = await endAcknowledged

      if (!acknowledged) {
        console.warn(
          'Gemini did not acknowledge the final interview turn before timeout.'
        )
      }

      socket.close()
    }

    socketRef.current = null
    endAckRef.current = null

    // Include transcription events delivered while the final turn drained.
    const finalReportTranscript =
      reportTranscriptRef.current || reportTranscript

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    }

    try {
      if (sessionId) {
        const response = await fetch(`${API_URL}/sessions/${sessionId}/end`, {
          method: 'PATCH',
          headers
        })

        if (!response.ok) {
          console.error('Could not end backend session.')
        }
      }

      if (interviewDetails?.interview_id) {
        const response = await fetch(
          `${API_URL}/interviews/${interviewDetails.interview_id}/complete`,
          { method: 'PATCH', headers }
        )

        if (!response.ok) {
          console.error('Could not complete backend interview.')
        }
      }
    } catch (error) {
      console.error('Interview ending error:', error)
    } finally {
      // Pass the final transcript to the parent component.
      // App.jsx must handle this argument to preserve it after navigation.
      onEndInterview(finalReportTranscript)
    }
  }

  // Cleanup
  useEffect(() => {
    return () => {
      window.clearTimeout(cameraResumeTimerRef.current)
      window.clearTimeout(cameraMuteTimerRef.current)
      cameraStreamRef.current?.getTracks().forEach(track => track.stop())
      micStreamRef.current?.getTracks().forEach(track => track.stop())
      faceLandmarkerRef.current?.close()
      faceLandmarkerRef.current = null

      processorRef.current?.disconnect()
      sourceRef.current?.disconnect()
      silentGainRef.current?.disconnect()

      if (captureContextRef.current) {
        captureContextRef.current.close().catch(() => {})
      }

      playbackSourcesRef.current.forEach(source => {
        try {
          source.stop()
        } catch {}
      })

      avatarAudioStreamRef.current?.getTracks().forEach(track => track.stop())

      if (playbackContextRef.current) {
        playbackContextRef.current.close().catch(() => {})
      }

      if (socketRef.current) {
        socketRef.current.close()
      }
    }
  }, [])

  const isCameraOn = Boolean(cameraStream && cameraStatus === 'active')
  const isMicOn = Boolean(micStream)
  const currentFaceMonitoringStatus = (
    isCameraOn
      ? faceMonitoringStatus === 'waiting'
        ? 'loading'
        : faceMonitoringStatus
      : 'waiting'
  )

  const totalQuestions =
    interviewDetails?.number_of_questions || questions?.length || 0

  return (
    <div className="interview-room">
      <header className="room-header">
        <div className="room-brand">
          <span>AI</span> InterviewerPro
        </div>

        <div
          className={`room-status interview-state-${interviewState.toLowerCase()}`}
          aria-live="polite"
        >
          <span className="status-dot"></span>
          {connectionStatus}
          <span className="interview-state-label">
            {interviewState.replace('_', ' ')}
          </span>
        </div>

        <button
          type="button"
          className="end-btn"
          onClick={() => setShowEndConfirmation(true)}
        >
          End Interview
        </button>
      </header>

      <main className="room-main">
        <div className="room-title">
          <p>LIVE INTERVIEW SESSION</p>
          <h1>{interviewDetails?.job_role} Interview</h1>
          <span>
            {interviewDetails?.experience_level} · {interviewDetails?.interview_type} · {totalQuestions} Questions
          </span>
        </div>

        <section className="video-grid">
          {/* AI Interviewer */}
          <div className="video-card interviewer-card">
            <div className="video-label">
              <span>AI INTERVIEWER</span>

              <span className="speaking-indicator">
                <span className="avatar-status-dot"></span>
                {isAiSpeaking
                  ? 'Speaking'
                  : isMicOn
                    ? 'Listening'
                    : 'Ready'}
              </span>
            </div>

            <div
              className={`avatar-placeholder ${
                isAiSpeaking
                  ? 'ai-speaking'
                  : isMicOn
                    ? 'ai-listening'
                    : ''
              }`}
              style={{
                position: 'relative',
                minHeight: '380px',
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <TalkingAvatarView
                avatarUrl={AVATARS.female}
                stream={avatarAudioStream}
                status={isMicOn ? 'listening' : 'thinking'}
                className="talking-avatar-view"
                style={{
                  width: '100%',
                  height: '380px',
                  minHeight: '380px',
                  background: 'transparent'
                }}
                onError={error => {
                  console.error('Talking Avatar error:', error)
                  setSpeechError(
                    'The AI interviewer avatar encountered an error.'
                  )
                }}
              />

              <div
                className="avatar-information"
                style={{
                  position: 'absolute',
                  bottom: '12px',
                  left: '0',
                  right: '0',
                  textAlign: 'center',
                  pointerEvents: 'none'
                }}
              >
                <h2>Alexandra</h2>
                <p>AI Interview Specialist</p>

                <span className="integration-label">
                  {isAiSpeaking
                    ? 'Speaking to candidate'
                    : isMicOn
                      ? 'Listening to your answer'
                      : 'Professional Interviewer'}
                </span>
              </div>
            </div>

            <div className="video-footer">
              Alexandra · AI Interviewer
            </div>
          </div>

          {/* Candidate Camera */}
          <div className="video-card candidate-card">
            <div className="video-label">
              <span>YOUR CAMERA</span>

              <span
                className={`camera-indicator camera-indicator-${cameraStatus}`}
                role="status"
                aria-live="polite"
              >
                <span className="camera-indicator-dot" />
                {cameraStatus === 'active'
                  ? 'Camera active'
                  : cameraStatus === 'warning'
                    ? 'Camera interrupted'
                    : 'Camera unavailable'}
              </span>
            </div>

            <div className="candidate-placeholder">
              {isCameraOn ? (
                <video
                  ref={videoRef}
                  className="candidate-video"
                  autoPlay
                  muted
                  playsInline
                />
              ) : (
                <>
                  <div className="candidate-avatar">S</div>
                  <h2>Candidate Video</h2>
                  <p>Your webcam preview will appear here.</p>
                </>
              )}

              {cameraError && (
                <p className="camera-error">{cameraError}</p>
              )}
            </div>

            <div className="video-footer">You</div>
          </div>
        </section>

        <section className="camera-privacy-notice" aria-label="Camera privacy notice">
          <strong>Camera privacy</strong>
          <p>
            Camera frames stay in your browser and are not recorded or uploaded.
            Optional face and head-position reminders are processed locally,
            are advisory only, and do not affect your interview score.
          </p>
          <small>
            {currentFaceMonitoringStatus === 'active'
              ? 'Local face reminders are active.'
              : currentFaceMonitoringStatus === 'loading'
                ? 'Preparing optional local face reminders…'
                : currentFaceMonitoringStatus === 'unavailable'
                  ? 'Optional face reminders are unavailable in this browser; camera connection monitoring remains active.'
                  : 'Optional face reminders start when your camera is active.'}
          </small>
        </section>

        {faceReminder && interviewState === 'ACTIVE' && (
          <div className="face-reminder" role="status" aria-live="polite">
            <span aria-hidden="true">ℹ</span>
            {faceReminder}
          </div>
        )}

        {/* Candidate Voice Detection Status */}
        <section className="room-note">
          <strong>Candidate Voice Activity</strong>

          <p>
            {isCandidateSpeaking
              ? '🎤 Candidate is Speaking'
              : isMicOn
                ? 'Waiting for Candidate'
                : 'Microphone is turned off'}
          </p>
        </section>

        {/* Interview Progress */}
        <section className="question-panel">
          <span className="question-tag">INTERVIEW PROGRESS</span>

          <h2>
            {interviewState === 'CAMERA_PAUSED'
              ? 'Interview paused'
              : interviewState === 'RESUMING'
                ? 'Resuming your interview...'
                : isAiSpeaking
              ? 'Alexandra is speaking...'
              : isConnected
                ? 'Your interview is in progress'
                : 'Preparing your interview...'}
          </h2>

          <p>
            {interviewState === 'CAMERA_PAUSED'
              ? 'Your answers and current interview session are preserved.'
              : isConnected && interviewState === 'ACTIVE'
              ? 'Listen to Alexandra and answer naturally using your microphone.'
              : 'Connecting to the AI interviewer. Please wait.'}
          </p>

          <div className="question-progress">
            <span>Question Progress</span>
            <strong>In progress / {totalQuestions}</strong>
          </div>

          <div className="progress-track">
            <div className="progress-fill"></div>
          </div>
        </section>

        {/* Interview Controls */}
        <section className="room-controls">
          <button
            type="button"
            className="control-btn"
            onClick={isMicOn ? stopMicrophone : startMicrophone}
            disabled={
              isMicStarting
              || !isCameraOn
              || interviewState !== 'ACTIVE'
            }
          >
            {isMicStarting
              ? 'Connecting Microphone...'
              : isMicOn
                ? '🎤 Stop Microphone'
                : '🎤 Start Microphone'}
          </button>

          <button
            type="button"
            className="control-btn"
            onClick={isCameraOn ? stopCamera : startCamera}
            disabled={isCameraStarting}
          >
            {isCameraStarting
              ? 'Connecting Camera...'
              : isCameraOn
                ? '📷 Stop Camera'
                : '📷 Start Camera'}
          </button>

          <button
            type="button"
            className="control-btn"
            onClick={toggleSpeaker}
          >
            {isSpeakerEnabled ? '🔊 Speaker On' : '🔇 Speaker Off'}
          </button>
        </section>

        {micError && (
          <div className="room-note">
            <strong>Microphone Error</strong>
            <p>{micError}</p>
          </div>
        )}

        {connectionError && (
          <div className="room-note">
            <strong>Gemini Connection Error</strong>
            <p>{connectionError}</p>
          </div>
        )}

        {speechError && (
          <div className="room-note">
            <strong>Audio Error</strong>
            <p>{speechError}</p>
          </div>
        )}

        {/* Conversation Transcript */}
        <section className="room-note">
          <strong>Interview Conversation</strong>

          <p style={{ whiteSpace: 'pre-wrap' }}>
            {transcript || 'Your conversation with Alexandra will appear here.'}
          </p>

          {transcript && (
            <button
              type="button"
              className="control-btn"
              onClick={clearTranscript}
            >
              Clear Transcript
            </button>
          )}
        </section>

        {/* Integration Status */}
        <div className="room-note">
          <strong>Integration Status</strong>

          <p>
            Gemini Live: {isConnected ? 'Connected' : 'Not connected'} ·
            Camera: {cameraStatus} ·
            Microphone: {isMicOn ? 'Streaming' : 'Stopped'} ·
            Candidate Voice: {isCandidateSpeaking ? 'Speaking' : 'Silent'} ·
            Avatar Audio: {avatarAudioStream ? 'Connected' : 'Waiting'} ·
            Speaker: {isSpeakerEnabled ? 'On' : 'Off'} ·
            Interview: {interviewState.replace('_', ' ')}.
          </p>
        </div>
      </main>

      {interviewState === 'CAMERA_PAUSED' && (
        <div className="camera-warning-overlay" role="alert">
          <section className="camera-warning-panel" aria-live="assertive">
            <span className="camera-warning-icon" aria-hidden="true">!</span>
            <h2>
              {cameraRecoveryReady && isCameraOn
                ? 'Camera connected successfully. You can resume your interview.'
                : 'Camera is turned OFF. Please turn ON your camera to continue the interview.'}
            </h2>
            <p>
              The interview is paused. Your transcript, answers, and current
              session are preserved.
            </p>
            {cameraRecoveryReady && isCameraOn ? (
              <button
                type="button"
                className="camera-resume-btn"
                onClick={resumeInterview}
                disabled={interviewState === 'RESUMING'}
              >
                Resume Interview
              </button>
            ) : (
              <button
                type="button"
                className="camera-resume-btn"
                onClick={startCamera}
                disabled={isCameraStarting}
              >
                {isCameraStarting ? 'Connecting Camera…' : 'Reconnect Camera'}
              </button>
            )}
            {cameraError && (
              <p className="camera-overlay-error">{cameraError}</p>
            )}
            <button
              type="button"
              className="camera-end-btn"
              onClick={() => setShowEndConfirmation(true)}
            >
              End Interview
            </button>
          </section>
        </div>
      )}

      {/* End Interview Confirmation */}
      {showEndConfirmation && (
        <div className="confirmation-overlay">
          <div className="confirmation-box">
            <h2>End Interview?</h2>

            <p>
              Are you sure you want to leave this interview session?
            </p>

            <div className="confirmation-actions">
              <button
                type="button"
                className="cancel-btn"
                onClick={() => setShowEndConfirmation(false)}
              >
                Continue Interview
              </button>

              <button
                type="button"
                className="confirm-btn"
                onClick={confirmEndInterview}
              >
                End Interview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default InterviewRoom
