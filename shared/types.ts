export type Persona = 'kid' | 'layman' | 'stickler'
export type Depth = 'intro' | 'exam' | 'pro'
export type Mode = 'text' | 'voice'
export type Duration = 5 | 10 | 15
export type Stage = 'preparing' | 'summary' | 'explain' | 'probe' | 'teach_back' | 'wrap' | 'grading' | 'done' | 'failed'
export type Coverage = 'covered' | 'partial' | 'missing'
export type Severity = 'high' | 'medium' | 'low'
export type Confidence = 'high' | 'low'
export type Mood = 'idle' | 'listening' | 'thinking' | 'curious' | 'confused' | 'aha' | 'happy' | 'reciting'
export type StudentAction = 'opening' | 'invite' | 'backchannel' | 'ask' | 'transfer' | 'teach_back' | 'end'
export type QuestionStyle = 'why_between' | 'what_means' | 'why' | 'example' | 'follow_through' | 'difference' | 'boundary' | 'rephrase'
export type IssueType = 'skipped_step' | 'jargon' | 'no_why' | 'factual_error' | 'confusion' | 'misleading_analogy'
  | 'vague' | 'circular' | 'no_example' | 'missing_point' | 'no_boundary'
export type IssueStatus = 'open' | 'resolved' | 'self_corrected' | 'unresolved'
export type TurnKind = 'normal' | 'done_explaining' | 'dont_know'

export const DEPTH_LABEL: Record<Depth, string> = { intro: '入门', exam: '考试', pro: '专业' }
export const QUESTION_BUDGET: Record<Duration, number> = { 5: 3, 10: 5, 15: 7 }

export interface PersonaInfo {
  name: string; title: string; blurb: string; background: string; maxChars: number
  color: string; difficulty: number; ttsPitch: number; ttsRate: number
}

export const PERSONAS: Record<Persona, PersonaInfo> = {
  kid: {
    name: '豆豆', title: '好奇小学生', blurb: '术语零容忍，最爱听例子',
    background: '你是小学五年级学生，只懂生活常识。任何专业词你都会问是什么意思，最喜欢听例子。',
    maxChars: 30, color: '#7fd6b4', difficulty: 1, ttsPitch: 1.5, ttsRate: 1.08,
  },
  layman: {
    name: '小问', title: '外行同学', blurb: '常识在线，专抓跳步',
    background: '你有高中毕业的常识水平，但这个概念你没学过。没解释的核心术语你会问，特别在意"中间是怎么一步步发生的"。',
    maxChars: 40, color: '#ffd23f', difficulty: 2, ttsPitch: 1.25, ttsRate: 1.02,
  },
  stickler: {
    name: '阿真', title: '较真同学', blurb: '爱抠边界，专找反例',
    background: '你学过一点相关基础，喜欢抠细节，常问"所有情况都这样吗""有没有反例"。',
    maxChars: 50, color: '#b9a3ff', difficulty: 3, ttsPitch: 1.1, ttsRate: 1.0,
  },
}

export interface Turn {
  n: number; who: 'user' | 'student'; text: string; at: number
  action?: StudentAction; mood?: Mood; kind?: TurnKind
}

export interface SkeletonPoint { id: string; level: 'core' | 'minor'; text: string; source: string; confidence?: Confidence }
export interface Skeleton {
  concept: string; type: 'mechanism' | 'definition' | 'principle' | 'method'; depth: string; definition: string
  points: SkeletonPoint[]; steps: { id: string; text: string }[]; prerequisites: string[]
  misconceptions: { id: string; wrong: string; fact: string }[]
  confusables: { concept: string; difference: string }[]
  boundaries: string[]; examples: { text: string; limits: string }[]
  transfer_questions: { q: string; answer_points: string[] }[]
  conflicts: string[]; split_suggestion: string[]
}

export interface Quote { turn: number; text: string }
export interface Issue {
  id: string; type: IssueType; severity: Severity; confidence: Confidence; points: string[]
  quote: Quote; note: string; askable: boolean; asked: number; status: IssueStatus
  confusion?: string; lastStyle?: QuestionStyle
}

export type DimKey = 'accuracy' | 'completeness' | 'coherence' | 'accessibility' | 'examples' | 'responsiveness'
export const DIMENSIONS: { key: DimKey; label: string; short: string; weight: number }[] = [
  { key: 'accuracy', label: '准确性', short: '准确', weight: 0.25 },
  { key: 'completeness', label: '完整性', short: '完整', weight: 0.2 },
  { key: 'coherence', label: '连贯性', short: '连贯', weight: 0.2 },
  { key: 'accessibility', label: '通俗性', short: '通俗', weight: 0.15 },
  { key: 'examples', label: '例子与类比', short: '例子', weight: 0.1 },
  { key: 'responsiveness', label: '应对追问', short: '应对', weight: 0.1 },
]
export type Level = 1 | 2 | 3 | 4
export interface DimScore { level: Level | null; reason: string }
export type Verdict = 'clear' | 'mostly' | 'partial' | 'unclear'
export const VERDICT_LABEL: Record<Verdict, string> = {
  clear: '讲明白了', mostly: '基本讲明白', partial: '部分讲明白', unclear: '还没讲明白',
}

export interface DisputeState { status: 'retracted' | 'maintained'; message: string; reason: string }
export interface ReportError {
  id: string; quote: Quote; problem: string; correction: string; basis: string
  severity: Severity; confidence: Confidence; dispute?: DisputeState
}
export interface ReportSelfCorrected { id: string; quote: Quote; note: string }
export interface ReportSkipped {
  id: string; quote: Quote; from: string; to: string; missing: string; stuck: string; filled: boolean; dispute?: DisputeState
}
export interface ReportUnclear { id: string; quote: Quote; problem: string; suggestion: string; dispute?: DisputeState }
export interface ReportMissing { id: string; point: string; text: string; level: 'core' | 'minor'; dispute?: DisputeState }
export interface ReportGap { id: string; quote: Quote; topic: string }
export interface ReportStrength { id: string; quote: Quote; why: string }
export type RevealPoint = SkeletonPoint & { coverage: Coverage | 'excluded' }

export interface Report {
  verdict: Verdict; verdictText: string; total: number; measured: number; vetoed: boolean
  dims: Record<DimKey, DimScore>
  errors: ReportError[]; selfCorrected: ReportSelfCorrected[]; skipped: ReportSkipped[]; unclear: ReportUnclear[]
  missing: ReportMissing[]; gaps: ReportGap[]; strengths: ReportStrength[]
  nextSteps: string[]; reviewCard: { front: string; back: string } | null; notes: string[]
  reveal: { definition: string; points: RevealPoint[]; steps: { id: string; text: string }[] }
  createdAt: number; promptVersion: string; demo: boolean
}

export interface StarInfo { id: string; level: 'core' | 'minor'; coverage: Coverage }
export interface PublicSession {
  id: string; concept: string; depth: Depth; persona: Persona; mode: Mode; duration: Duration; selfRating: number
  stage: Stage; turns: Turn[]; stars: StarInfo[]; learnedTerms: string[]
  questionsAsked: number; questionBudget: number; transferAsked: boolean; retakeOf: string | null
  createdAt: number; report: Report | null; demo: boolean
}

export interface SessionSummary {
  id: string; createdAt: number; persona: Persona; selfRating: number; stage: Stage
  total: number | null; measured: number | null; verdict: Verdict | null
}
export interface ConceptSummary { key: string; concept: string; sessions: SessionSummary[] }
export interface Meta {
  demo: boolean; asr: 'server' | 'browser'; promptVersion: string
  provider: string | null; models: Record<string, string> | null; thinking: string | null; configError: string | null
  /** 接口格式和推理强度，Anthropic 格式时才有推理强度。 */
  format?: 'openai' | 'anthropic'; effort?: string | null
}
export interface CheckItem { name: string; ok: boolean; ms: number; detail: string }

export type RoleKey = 'skeleton' | 'analyzer' | 'student' | 'evaluator'
export interface LLMPresetView { id: string; label: string; baseUrl: string; models: Partial<Record<RoleKey, string>>; hint: string; keyUrl: string }
/** 设置页看到的模型配置。密钥只给打码后的样子。 */
export interface LLMConfigView {
  source: 'ui' | 'env' | 'none'; editable: boolean; provider: string; baseUrl: string; keyMasked: string
  model: string; models: Partial<Record<RoleKey, string>>; effective: Record<RoleKey, string>
  thinking: string; error: string | null; presets: LLMPresetView[]
  /** 拍照导入课本用的视觉模型：已保存的值和实际生效的值（可能是厂商默认）。 */
  vision: string; visionEffective: string
  format: 'openai' | 'anthropic'; effort: string
}
/** 网页提交的模型配置。apiKey 留空表示沿用已保存的密钥（只在厂商和接口地址都没变时）。 */
export interface LLMConfigInput {
  provider: string; apiKey?: string; baseUrl?: string; model?: string; models?: Partial<Record<RoleKey, string>>; thinking?: string
  vision?: string
  /** 只对自定义接口有效。 */
  format?: 'openai' | 'anthropic'; effort?: string
}
export interface CreateSessionBody {
  concept: string; material?: string; depth: Depth; persona: Persona; mode: Mode; duration: Duration; selfRating: number
  /** "只讲薄弱点"：基于这次会话的报告开一次 5 分钟的短复讲。 */
  retakeOf?: string
}
export interface PrepareResult { status: 'ready' | 'split'; split?: string[] }

export type StreamEvent =
  | { type: 'user_turn'; turn: Turn }
  | { type: 'progress'; stars: StarInfo[]; learnedTerms: string[]; questionsAsked: number }
  | { type: 'student_start'; action: StudentAction; mood: Mood; aha: boolean; n: number }
  | { type: 'delta'; text: string }
  | { type: 'student_end'; turn: Turn }
  | { type: 'stage'; stage: Stage }
  | { type: 'error'; message: string; rollback?: number }
  | { type: 'done' }
