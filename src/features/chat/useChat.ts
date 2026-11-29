import { useCallback, useEffect, useRef, useState } from 'react'
import { declareDeviation } from '../nutrition/nutritionApi'
import { declareMissedSession } from '../session/sessionApi'
import * as api from './chatApi'
import type { ChatAction, ChatContext, ChatExercise, ChatMessage, ChatState } from './types'

/** Messages précédents renvoyés avec chaque question : assez pour suivre le fil, pas plus. */
const HISTORY_LIMIT = 10

let nextId = 0
const newId = () => `message-${++nextId}`

export function useChat(context: ChatContext): ChatState {
  const { day, programDayId, sessionName, exerciseId } = context

  const [loading, setLoading] = useState(exerciseId !== null)
  const [exercise, setExercise] = useState<ChatExercise | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Miroirs synchrones : deux gestes rapprochés doivent voir le même état.
  const messagesRef = useRef<ChatMessage[]>([])
  const pendingRef = useRef(false)

  const update = useCallback((next: ChatMessage[]) => {
    messagesRef.current = next
    setMessages(next)
  }, [])

  // Le panneau est remonté à chaque nouvel exercice (clé côté appelant) : l'état initial suffit.
  useEffect(() => {
    if (exerciseId === null) return
    let active = true
    api
      .fetchExerciseContext(exerciseId)
      .then((found) => {
        if (active) setExercise(found)
      })
      .catch(() => {
        // Sans les remplaçants, le chat reste utile : l'assistant dira qu'il n'en a pas.
        if (active) setExercise(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [exerciseId])

  const send = useCallback(
    async (text: string) => {
      const message = text.trim()
      if (!message || pendingRef.current) return

      const history = messagesRef.current
        .slice(-HISTORY_LIMIT)
        .map(({ role, content }) => ({ role, content }))
      update([...messagesRef.current, { id: newId(), role: 'user', content: message }])
      pendingRef.current = true
      setPending(true)
      setError(null)

      try {
        const answer = await api.ask({
          message,
          history,
          context: { kind: 'session', day, sessionName, exercise },
        })
        const reply: ChatMessage = {
          id: newId(),
          role: 'assistant',
          content: answer.reply,
          replacement: answer.replacement,
          ...(answer.action === 'none'
            ? {}
            : { action: { type: answer.action, status: 'proposed', reason: answer.missedReason } }),
        }
        update([...messagesRef.current, reply])
        // La trace sert au suivi : un échec d'écriture ne doit pas gêner la séance.
        api
          .saveMessages(
            [
              { role: 'user', content: message },
              { role: 'assistant', content: answer.reply },
            ],
            null,
          )
          .catch(() => {})
      } catch {
        setError('L’assistant ne répond pas. Vérifiez le réseau, puis réessayez.')
      } finally {
        pendingRef.current = false
        setPending(false)
      }
    },
    [day, sessionName, exercise, update],
  )

  const confirm = useCallback(
    async (messageId: string) => {
      const action = messagesRef.current.find((message) => message.id === messageId)?.action
      if (!action || action.status === 'saving' || action.status === 'done') return

      const setStatus = (status: ChatAction['status']) =>
        update(
          messagesRef.current.map((message) =>
            message.id === messageId && message.action
              ? { ...message, action: { ...message.action, status } }
              : message,
          ),
        )

      setStatus('saving')
      try {
        if (action.type === 'declare_deviation') {
          await declareDeviation(day)
        } else {
          if (programDayId === null) throw new Error('Aucune séance au programme ce jour-là.')
          await declareMissedSession({ day, programDayId, reason: action.reason ?? null })
        }
        setStatus('done')
      } catch {
        setStatus('failed')
      }
    },
    [day, programDayId, update],
  )

  return { loading, exercise, messages, pending, error, send, confirm }
}
