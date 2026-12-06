import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { CreateSessionBody, Mood, PublicSession, StreamEvent, StudentAction, Turn, TurnKind } from '@shared/types'
import { api, ApiError } from '../api'
import { sfx } from './sfx'
import { speak, stopSpeech } from './speech'

export type Phase = 'loading' | 'preparing' | 'split' | 'live' | 'grading' | 'failed' | 'missing'

/** 讲解页的状态：会话数据、学生正在说的话、小问的表情，以及和服务端的往来。 */
export function useSession(id: string) {
  const router = useRouter()
  const s = ref<PublicSession | null>(null)
  const phase = ref<Phase>('loading')
  const split = ref<string[]>([])
  const errorText = ref('')
  const live = ref<{ n: number; text: string; action: StudentAction } | null>(null)
  const mood = ref<Mood>('idle')
  const talking = ref(false)
  const busy = ref(false)
  const toast = ref('')
  const hint = ref('')
  const restore = ref<{ text: string; at: number } | null>(null)
  let toastTimer = 0

  function say(msg: string) {
    toast.value = msg
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => (toast.value = ''), 3800)
  }

  async function voice(turn: Turn, force = false) {
    if (!s.value || (s.value.mode !== 'voice' && !force)) return
    talking.value = true
    await speak(turn.text, s.value.persona, force)
    talking.value = false
  }

  function onEvent(e: StreamEvent) {
    const cur = s.value!
    if (e.type === 'user_turn') cur.turns.push(e.turn)
    else if (e.type === 'progress') {
      cur.stars = e.stars
      cur.learnedTerms = e.learnedTerms
      cur.questionsAsked = e.questionsAsked
    } else if (e.type === 'student_start') {
      live.value = { n: e.n, text: '', action: e.action }
      mood.value = e.aha ? 'aha' : e.mood
      if (e.aha) {
        sfx.aha()
        setTimeout(() => { if (mood.value === 'aha') mood.value = e.mood }, 1600)
      }
    } else if (e.type === 'delta' && live.value) live.value.text += e.text
    else if (e.type === 'student_end') {
      live.value = null
      cur.turns.push(e.turn)
      if (mood.value !== 'aha') mood.value = e.turn.mood ?? 'idle'
      if (e.turn.action === 'ask') sfx.pop()
      void voice(e.turn)
    } else if (e.type === 'stage') cur.stage = e.stage
    else if (e.type === 'error') {
      say(e.message)
      live.value = null
      mood.value = 'confused'
      if (e.rollback) {
        const t = cur.turns.find((x) => x.n === e.rollback)
        cur.turns = cur.turns.filter((x) => x.n < e.rollback!)
        if (t && (!t.kind || t.kind === 'normal')) restore.value = { text: t.text, at: Date.now() }
      }
    }
  }

  async function load() {
    try {
      s.value = await api.get(id)
    } catch (e) {
      errorText.value = (e as Error).message
      phase.value = 'missing'
      return
    }
    const st = s.value.stage
    if (st === 'done') return router.replace(`/report/${id}`)
    if (st === 'preparing' || st === 'failed') return prepare()
    if (st === 'grading' || st === 'wrap') return finish()
    phase.value = 'live'
    const last = s.value.turns[s.value.turns.length - 1]
    mood.value = last?.who === 'student' ? last.mood ?? 'idle' : 'listening'
    if (!s.value.turns.length) await open()
  }

  async function prepare(force = false) {
    phase.value = 'preparing'
    mood.value = 'thinking'
    try {
      const r = await api.prepare(id, force)
      if (r.status === 'split') {
        split.value = r.split ?? []
        phase.value = 'split'
        mood.value = 'confused'
        return
      }
      s.value = await api.get(id)
      phase.value = 'live'
      await open()
    } catch (e) {
      errorText.value = (e as Error).message
      phase.value = 'failed'
      mood.value = 'confused'
    }
  }

  async function open() {
    busy.value = true
    try {
      await api.open(id, onEvent)
    } catch (e) {
      say((e as Error).message)
    } finally {
      busy.value = false
    }
  }

  async function send(text: string, kind: TurnKind) {
    if (busy.value || !s.value) return
    stopSpeech()
    busy.value = true
    mood.value = 'thinking'
    try {
      await api.turn(id, text, kind, onEvent)
    } catch (e) {
      say((e as Error).message)
      const fresh = await api.get(id).catch(() => null)
      if (fresh) s.value = fresh
      const kept = fresh?.turns.some((t) => t.who === 'user' && t.text === text)
      if (!kept && kind === 'normal') restore.value = { text, at: Date.now() }
      live.value = null
      mood.value = 'confused'
    } finally {
      busy.value = false
    }
    if (s.value?.stage === 'wrap') await finish()
  }

  async function finish() {
    stopSpeech()
    phase.value = 'grading'
    mood.value = 'reciting'
    for (let i = 0; i < 90; i++) {
      try {
        await api.finish(id)
        sfx.stamp()
        return router.replace(`/report/${id}`)
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && /稍等/.test(e.message)) {
          await new Promise((r) => setTimeout(r, 2000))
          continue
        }
        say((e as Error).message)
        break
      }
    }
    phase.value = 'live'
    mood.value = 'confused'
    s.value = await api.get(id).catch(() => s.value)
  }

  async function getHint() {
    try {
      hint.value = (await api.hint(id)).text
      sfx.hint()
    } catch (e) {
      say((e as Error).message)
    }
  }

  /** 学生的追问里用「」引用了用户的哪句话，就在那句话上画线。 */
  const marks = computed(() => {
    const out: Record<number, string[]> = {}
    const turns = s.value?.turns ?? []
    for (const t of turns) {
      if (t.who !== 'student') continue
      for (const m of t.text.matchAll(/「([^」]{2,40})」/g)) {
        const u = [...turns].reverse().find((x) => x.who === 'user' && x.n < t.n && x.text.includes(m[1]))
        if (u) (out[u.n] ??= []).push(m[1])
      }
    }
    return out
  })

  async function pickSplit(concept: string) {
    const saved = sessionStorage.getItem(`feynman.setup.${id}`)
    if (!saved) return router.push({ path: '/setup', query: { concept } })
    const body = { ...(JSON.parse(saved) as CreateSessionBody), concept }
    const r = await api.create(body).catch((e: Error) => (say(e.message), null))
    if (!r) return
    sessionStorage.setItem(`feynman.setup.${r.id}`, JSON.stringify(body))
    router.replace(`/session/${r.id}`)
  }

  return {
    s, phase, split, errorText, live, mood, talking, busy, toast, hint, restore, marks,
    load, prepare, send, finish, getHint, pickSplit, replay: (t: Turn) => voice(t, true),
  }
}
