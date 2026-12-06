import * as THREE from 'three'
import { baseXZ, cellAngle, cellOwner, isQuestionCell, laneXZ, planeXZ, RING, RING_R, SEATS, type Seat } from '@shared/chess'

/**
 * 书桌场景：阿博（戴眼镜的白鹭）和小问（白色小团子）坐在书桌两边，桌上摊着课本。
 * 画风：卡通平涂 + 描线后处理（按深度和法线找边，线条带轻微抖动），和"咿呀学语"原型同一套写法。
 * 只负责画面；角色的情绪由外部通过 setMood / talk 驱动。
 */

export type Who = 'xiaowen' | 'abo'
export type Mood = 'idle' | 'listening' | 'thinking' | 'curious' | 'confused' | 'aha' | 'happy' | 'sleepy'

const C = {
  bg: '#ffe08a', wall: '#ffe08a', floor: '#eec38c', board: '#2c4a3b', ink: '#23263a', white: '#ffffff', off: '#f4efe4', wood: '#d9b48a', woodD: '#b98d5e',
  sage: '#a9c196', mustard: '#f0c24b', red: '#d0503f', sky: '#cfe3ee', grey: '#a7a6a0', cheek: '#f3b8a8', beak: '#f0a43c',
}

export interface Anchor { x: number; y: number; visible: boolean }

export interface DeskScene {
  /** 角色头顶在画布上的位置（CSS 像素，相对画布左上角），用来摆放对话气泡。 */
  anchor(who: Who): Anchor
  /** 黑板上写的字：课名和一行小字。 */
  setBoard(title: string, sub: string): void
  setMood(who: Who, mood: Mood): void
  talk(who: Who | null): void
  /** 小问头顶的"灯泡"：讲通一条时闪一下。 */
  spark(): void
  setQuality(high: boolean): void
  /** 飞行棋：打开后书桌上的课本收起来，换成棋盘，镜头抬高往下看。 */
  setChess(on: boolean): void
  /** 把三架飞机摆到这些位置（不带动画）。 */
  placePlanes(pos: Record<Seat, number>): void
  /** 一架飞机沿着这些位置一格一格跳过去，跳完 resolve。 */
  movePlane(seat: Seat, path: number[]): Promise<void>
  /** 骰子转起来，停在 value 上，转完 resolve。 */
  rollDice(value: number): Promise<void>
  /** 某架飞机被撞回基地时晃一下。 */
  bump(seat: Seat): void
  dispose(): void
}

export function createDesk(canvas: HTMLCanvasElement, opts: { reducedMotion: boolean }): DeskScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' })
  let DPR = Math.min(devicePixelRatio, 1.75)
  renderer.setPixelRatio(DPR)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene()
  const BG = new THREE.Color(C.bg)
  scene.background = BG
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60)
  const LOOK = new THREE.Vector3(0, 1.55, 0)
  camera.position.set(0, 2.5, 5.6)
  camera.lookAt(LOOK)

  const ramp = new THREE.DataTexture(new Uint8Array([205, 240, 255]), 3, 1, THREE.RedFormat)
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter
  ramp.needsUpdate = true
  const mats = new Map<string, THREE.Material>()
  const mat = (c: string) => mats.get(c) ?? mats.set(c, new THREE.MeshToonMaterial({ color: c, gradientMap: ramp })).get(c)!
  const flat = (c: string) => new THREE.MeshBasicMaterial({ color: c })
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = scene, shadow = true) => {
    const o = new THREE.Mesh(g, m)
    o.position.set(x, y, z)
    o.castShadow = shadow
    o.receiveShadow = true
    p.add(o)
    return o
  }
  const noLine = <T extends THREE.Object3D>(o: T) => {
    o.layers.set(1)
    return o
  }
  camera.layers.enable(1)
  function rbox(w: number, h: number, d: number, r = 0.06) {
    const b = r * 0.6, ww = w - 2 * b, hh = h - 2 * b, cr = Math.min(r, ww / 2, hh / 2), x = -ww / 2, y = -hh / 2
    const s = new THREE.Shape()
    s.moveTo(x + cr, y); s.lineTo(x + ww - cr, y); s.absarc(x + ww - cr, y + cr, cr, -Math.PI / 2, 0)
    s.lineTo(x + ww, y + hh - cr); s.absarc(x + ww - cr, y + hh - cr, cr, 0, Math.PI / 2)
    s.lineTo(x + cr, y + hh); s.absarc(x + cr, y + hh - cr, cr, Math.PI / 2, Math.PI)
    s.lineTo(x, y + cr); s.absarc(x + cr, y + cr, cr, Math.PI, Math.PI * 1.5)
    const dd = Math.max(d - 2 * b, 0.001)
    const g = new THREE.ExtrudeGeometry(s, { depth: dd, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 6 })
    g.translate(0, 0, -dd / 2)
    g.computeVertexNormals()
    return g
  }

  // ---------- 房间 ----------
  // 墙和地板做得足够大，宽屏时也看不到边
  add(new THREE.BoxGeometry(34, 0.06, 16), mat(C.floor), 0, -0.03, -1, scene, false)
  add(new THREE.BoxGeometry(34, 9, 0.16), mat(C.wall), 0, 4.5, -3.2, scene, false)
  for (let i = -8; i <= 8; i++) noLine(add(new THREE.BoxGeometry(0.02, 0.004, 16), flat('#d9a86c'), i * 0.9, 0.004, -1, scene, false))
  add(new THREE.BoxGeometry(34, 0.5, 0.06), mat(C.white), 0, 0.25, -3.1, scene, false)
  // 窗：小山和太阳
  const win = new THREE.Group()
  win.position.set(-3.3, 2.6, -3.1)
  scene.add(win)
  noLine(add(new THREE.PlaneGeometry(1.6, 1.1), flat(C.sky), 0, 0, 0.005, win, false))
  noLine(add(new THREE.CircleGeometry(0.5, 32, 0, Math.PI), flat('#8fb77d'), -0.35, -0.55, 0.01, win, false))
  noLine(add(new THREE.CircleGeometry(0.36, 32, 0, Math.PI), flat('#a9c99a'), 0.4, -0.55, 0.012, win, false))
  noLine(add(new THREE.CircleGeometry(0.1, 24), flat(C.mustard), 0.5, 0.25, 0.012, win, false))
  for (const [x, y, w, h] of [[0, 0.58, 1.8, 0.1], [0, -0.58, 1.8, 0.1], [-0.85, 0, 0.1, 1.26], [0.85, 0, 0.1, 1.26], [0, 0, 0.06, 1.1]]) add(rbox(w, h, 0.12, 0.03), mat(C.white), x, y, 0.05, win)
  // 书架
  add(rbox(1.6, 0.06, 0.3, 0.02), mat(C.wood), 3.4, 2.3, -3.0)
  ;[C.red, C.white, C.sage, C.ink, '#6b8fd6'].forEach((c, i) => add(rbox(0.16, 0.38 + (i % 2) * 0.06, 0.24, 0.02), mat(c), 2.85 + i * 0.22, 2.54 + (i % 2) * 0.03, -3.0))

  // ---------- 黑板 ----------
  const board = new THREE.Group()
  board.position.set(0, 3.05, -3.08)
  scene.add(board)
  add(rbox(3.5, 1.55, 0.1, 0.05), mat(C.wood), 0, 0, 0, board)
  const boardCanvas = document.createElement('canvas')
  boardCanvas.width = 1024
  boardCanvas.height = 436
  const boardTex = new THREE.CanvasTexture(boardCanvas)
  boardTex.colorSpace = THREE.SRGBColorSpace
  boardTex.anisotropy = 4
  noLine(add(new THREE.PlaneGeometry(3.3, 1.4), new THREE.MeshBasicMaterial({ map: boardTex }), 0, 0, 0.056, board, false))
  add(rbox(3.0, 0.06, 0.16, 0.02), mat(C.woodD), 0, -0.74, 0.1, board)
  ;[C.white, C.mustard, C.red].forEach((c, i) => add(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), mat(c), -1.1 + i * 0.2, -0.69, 0.12, board).rotation.z = Math.PI / 2)
  let boardText = { title: '', sub: '' }
  function drawBoard() {
    const g = boardCanvas.getContext('2d')!
    const W = boardCanvas.width, H = boardCanvas.height
    g.fillStyle = C.board
    g.fillRect(0, 0, W, H)
    // 没擦干净的粉笔印
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(255,255,255,${0.025 + Math.random() * 0.03})`
      g.beginPath()
      g.ellipse(Math.random() * W, Math.random() * H, 40 + Math.random() * 120, 10 + Math.random() * 30, Math.random() * 3, 0, Math.PI * 2)
      g.fill()
    }
    const font = (w: number, px: number) => `${w} ${px}px "LXGW WenKai", "KaiTi", serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#f6f2e4'
    let px = 92
    g.font = font(700, px)
    while (g.measureText(boardText.title).width > W - 120 && px > 44) g.font = font(700, (px -= 4))
    g.fillText(boardText.title, W / 2, H * 0.4)
    // 标题下面一道粉笔线
    const tw = Math.min(W - 160, g.measureText(boardText.title).width)
    g.strokeStyle = 'rgba(255, 224, 122, 0.9)'
    g.lineWidth = 7
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(W / 2 - tw / 2, H * 0.58)
    g.quadraticCurveTo(W / 2, H * 0.62, W / 2 + tw / 2, H * 0.57)
    g.stroke()
    g.font = font(400, 40)
    g.fillStyle = 'rgba(255, 224, 122, 0.95)'
    g.fillText(boardText.sub, W / 2, H * 0.78)
    boardTex.needsUpdate = true
  }

  // ---------- 书桌和课本 ----------
  add(rbox(3.4, 0.1, 1.5, 0.04), mat(C.wood), 0, 0.82, 0)
  for (const [x, z] of [[-1.55, -0.6], [1.55, -0.6], [-1.55, 0.6], [1.55, 0.6]]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.78, 10), mat(C.woodD), x, 0.39, z)
  const book = new THREE.Group()
  book.position.set(0, 0.88, 0.15)
  book.rotation.x = -0.05
  scene.add(book)
  ;[-1, 1].forEach((s) => {
    const page = add(rbox(0.62, 0.03, 0.8, 0.02), mat(C.white), s * 0.32, 0.02, 0, book)
    page.rotation.z = -s * 0.06
    for (let i = 0; i < 6; i++) noLine(add(new THREE.BoxGeometry(0.44, 0.003, 0.012), flat('#cfc7b6'), s * 0.32, 0.04 + (s > 0 ? 0.02 : 0), -0.28 + i * 0.1, book, false))
  })
  add(rbox(1.32, 0.02, 0.86, 0.02), mat(C.red), 0, -0.005, 0, book)
  const pencil = add(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6), mat(C.mustard), 0.9, 0.9, 0.35)
  pencil.rotation.set(Math.PI / 2, 0, 0.6)
  const mug = add(new THREE.CylinderGeometry(0.11, 0.1, 0.22, 20), mat(C.sage), -1.1, 0.98, -0.2)
  const mugHandle = add(new THREE.TorusGeometry(0.06, 0.018, 8, 14), mat(C.sage), -1.22, 0.98, -0.2)
  mugHandle.rotation.y = Math.PI / 2
  const deskProps: THREE.Object3D[] = [book, pencil, mug, mugHandle]

  // ---------- 脸 ----------
  function face(head: THREE.Object3D, r: number, z: number) {
    const eyes: THREE.Mesh[] = []
    for (const s of [-1, 1]) {
      const e = noLine(add(new THREE.SphereGeometry(r * 0.1, 14, 10), flat(C.ink), s * r * 0.32, r * 0.05, z, head, false))
      e.scale.set(1, 1.25, 0.5)
      eyes.push(e)
      const ck = noLine(add(new THREE.CircleGeometry(r * 0.12, 20), flat(C.cheek), s * r * 0.55, -r * 0.18, z - r * 0.1, head, false))
      ck.rotation.y = s * 0.5
    }
    const mouth = noLine(add(new THREE.TorusGeometry(r * 0.09, r * 0.022, 6, 14, Math.PI), flat(C.ink), 0, -r * 0.18, z + 0.005, head, false))
    mouth.rotation.z = Math.PI
    const o = noLine(add(new THREE.SphereGeometry(r * 0.08, 12, 10), flat(C.ink), 0, -r * 0.2, z, head, false))
    o.visible = false
    return { eyes, mouth, o }
  }

  // ---------- 小问：白色小团子 ----------
  const xw = new THREE.Group()
  xw.position.set(-1.2, 0.86, 0.8)
  xw.rotation.y = 0.32
  xw.scale.setScalar(1.3)
  scene.add(xw)
  const xwBody = add(new THREE.SphereGeometry(0.42, 32, 24), mat(C.white), 0, 0.36, 0, xw)
  xwBody.scale.set(1, 0.9, 0.95)
  const xwHead = new THREE.Group()
  xwHead.position.set(0, 0.62, 0.05)
  xw.add(xwHead)
  // 小团子的头和身子连成一体：头是身体上方的凸起
  const xwTop = add(new THREE.SphereGeometry(0.3, 28, 20), mat(C.white), 0, 0.05, 0, xwHead)
  xwTop.scale.set(1.1, 0.85, 1)
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.09, 16, 12), mat(C.white), s * 0.2, 0.25, -0.02, xwHead).scale.set(1, 1.2, 1)
  const xwFace = face(xwHead, 0.3, 0.28)
  const xwArms = [-1, 1].map((s) => {
    const a = add(new THREE.SphereGeometry(0.1, 14, 10), mat(C.white), s * 0.36, 0.3, 0.22, xw)
    a.scale.set(0.8, 1, 0.8)
    return a
  })
  // 头顶的灯泡（讲通时亮）
  const bulb = new THREE.Group()
  bulb.position.set(0, 0.55, 0)
  xwHead.add(bulb)
  const bulbM = new THREE.MeshBasicMaterial({ color: C.mustard, transparent: true, opacity: 0 })
  noLine(add(new THREE.SphereGeometry(0.08, 16, 12), bulbM, 0, 0, 0, bulb, false))
  const rays = [-1, 0, 1].map((k) => {
    const r = noLine(add(new THREE.BoxGeometry(0.02, 0.1, 0.02), new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0 }), k * 0.13, 0.12 - Math.abs(k) * 0.03, 0, bulb, false))
    r.rotation.z = -k * 0.6
    return r
  })
  // 问号（困惑时）
  const qm = new THREE.Group()
  qm.position.set(0.3, 0.45, 0)
  xwHead.add(qm)
  const qmM = new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0 })
  noLine(add(new THREE.TorusGeometry(0.06, 0.016, 8, 16, Math.PI * 1.4), qmM, 0, 0.06, 0, qm, false)).rotation.z = -0.9
  noLine(add(new THREE.SphereGeometry(0.018, 8, 6), qmM, -0.01, -0.06, 0, qm, false))

  // ---------- 阿博：戴眼镜的白鹭 ----------
  const ab = new THREE.Group()
  ab.position.set(1.3, 0.86, 0.6)
  ab.rotation.y = -0.32
  ab.scale.setScalar(1.22)
  scene.add(ab)
  const abBody = add(new THREE.SphereGeometry(0.34, 28, 20), mat(C.white), 0, 0.34, 0, ab)
  abBody.scale.set(0.9, 1.15, 0.9)
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.5, 12), mat(C.white), 0, 0.85, 0.02, ab)
  const abHead = new THREE.Group()
  abHead.position.set(0, 1.15, 0.05)
  ab.add(abHead)
  add(new THREE.SphereGeometry(0.2, 24, 18), mat(C.white), 0, 0, 0, abHead)
  const beak = add(new THREE.ConeGeometry(0.05, 0.4, 12), mat(C.beak), 0, -0.04, 0.33, abHead)
  beak.rotation.x = Math.PI / 2 + 0.15
  const abFace = face(abHead, 0.2, 0.18)
  abFace.mouth.visible = false
  for (const s of [-1, 1]) {
    const ring = add(new THREE.TorusGeometry(0.06, 0.012, 8, 20), mat(C.ink), s * 0.064, 0.012, 0.185, abHead)
    ring.scale.set(1, 0.9, 1)
  }
  add(new THREE.BoxGeometry(0.04, 0.012, 0.012), mat(C.ink), 0, 0.02, 0.19, abHead)
  // 书包带和小书包
  const bag = add(rbox(0.26, 0.28, 0.12, 0.05), mat(C.sage), 0.05, 0.38, -0.3, ab)
  bag.rotation.y = 0.2
  const strap = add(new THREE.TorusGeometry(0.33, 0.02, 6, 30), mat(C.sage), 0, 0.5, 0, ab)
  strap.rotation.set(Math.PI / 2 + 0.25, 0.2, 0)
  const abWing = add(new THREE.SphereGeometry(0.14, 14, 10), mat(C.off), -0.28, 0.4, 0.05, ab)
  abWing.scale.set(0.45, 1.2, 0.9)

  // ---------- 飞行棋棋盘 ----------
  const SEAT_C: Record<Seat, string> = { user: '#1d1a2b', xiaowen: '#ff7a30', abo: '#3d6bff' }
  const SEAT_SOFT: Record<Seat, string> = { user: '#cfcbe0', xiaowen: '#ffd2b5', abo: '#c9d6ff' }
  const BOARD_R = 0.7
  const chess = new THREE.Group()
  chess.position.set(0, 0.88, 0.12)
  chess.visible = false
  scene.add(chess)
  const at = (x: number, z: number, y = 0) => new THREE.Vector3(x * BOARD_R, y, z * BOARD_R)
  add(new THREE.CylinderGeometry(BOARD_R * 1.04, BOARD_R * 1.04, 0.04, 64), mat('#fff6dc'), 0, 0.02, 0, chess)
  // 外圈 24 格：题目格是黄色带问号，其余按三人的颜色，起点格用深色
  const qTex = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    g.fillStyle = '#1d1a2b'
    g.font = '900 46px "LXGW WenKai", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('?', 32, 36)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  })()
  const qMat = new THREE.MeshBasicMaterial({ map: qTex, transparent: true })
  for (let i = 0; i < RING; i++) {
    const a = cellAngle(i)
    const p = at(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0.05)
    const owner = cellOwner(i)
    const q = isQuestionCell(i)
    const start = owner !== null && [0, 8, 16].includes(i)
    const color = q ? '#ffd84a' : owner ? (start ? SEAT_C[owner] : SEAT_SOFT[owner]) : '#fff'
    add(new THREE.CylinderGeometry(0.068, 0.068, 0.025, 20), mat(color), p.x, p.y, p.z, chess)
    if (q) {
      const icon = noLine(add(new THREE.PlaneGeometry(0.09, 0.09), qMat, p.x, p.y + 0.014, p.z, chess, false))
      icon.rotation.x = -Math.PI / 2
    }
  }
  for (const seat of SEATS) {
    for (const l of laneXZ(seat)) {
      const p = at(l.x, l.z, 0.05)
      add(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 16), mat(SEAT_SOFT[seat]), p.x, p.y, p.z, chess)
    }
    const b = baseXZ(seat)
    const pb = at(b.x, b.z, 0.045)
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 24), mat(SEAT_C[seat]), pb.x, pb.y, pb.z, chess)
  }
  add(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 28), mat('#ffd84a'), 0, 0.06, 0, chess)

  // 三架飞机：圆身子、一对机翼、尾翼，颜色跟座位走
  function makePlane(seat: Seat) {
    const g = new THREE.Group()
    const wing = seat === 'user' ? '#ffd84a' : '#fff'
    const body = add(new THREE.CapsuleGeometry(0.028, 0.08, 6, 12), mat(SEAT_C[seat]), 0, 0.04, 0, g)
    body.rotation.x = Math.PI / 2
    add(rbox(0.16, 0.012, 0.04, 0.01), mat(wing), 0, 0.04, 0.005, g)
    add(rbox(0.06, 0.01, 0.02, 0.006), mat(wing), 0, 0.042, -0.055, g)
    add(rbox(0.01, 0.04, 0.02, 0.005), mat(SEAT_C[seat]), 0, 0.06, -0.055, g)
    chess.add(g)
    return g
  }
  const planes: Record<Seat, THREE.Group> = { user: makePlane('user'), xiaowen: makePlane('xiaowen'), abo: makePlane('abo') }
  const planePos: Record<Seat, number> = { user: -1, xiaowen: -1, abo: -1 }
  const bumpT: Record<Seat, number> = { user: 0, xiaowen: 0, abo: 0 }
  // 同一格上有几架飞机时稍微错开
  const OFFSET: Record<Seat, [number, number]> = { user: [0, 0.03], xiaowen: [-0.03, -0.02], abo: [0.03, -0.02] }
  function planeTarget(seat: Seat, pos: number) {
    const { x, z } = planeXZ(seat, pos)
    const v = at(x, z, 0.065)
    const shared = SEATS.some((o) => o !== seat && planePos[o] === pos && pos !== -1)
    if (shared || pos === 28) {
      v.x += OFFSET[seat][0]
      v.z += OFFSET[seat][1]
    }
    return v
  }
  /** 机头朝向：在外圈沿前进方向，在基地和终点跑道朝棋盘中心。 */
  function heading(seat: Seat, pos: number) {
    const { x, z } = planeXZ(seat, pos)
    return pos >= RING || pos < 0 ? Math.atan2(-x, -z) : Math.atan2(-z, x)
  }
  function placePlane(seat: Seat, pos: number) {
    planePos[seat] = pos
    const p = planes[seat]
    p.position.copy(planeTarget(seat, pos))
    p.rotation.y = heading(seat, pos)
  }

  // 骰子：六个面画点
  const PIPS: Record<number, [number, number][]> = {
    1: [[64, 64]], 2: [[36, 36], [92, 92]], 3: [[34, 34], [64, 64], [94, 94]], 4: [[36, 36], [92, 36], [36, 92], [92, 92]],
    5: [[34, 34], [94, 34], [64, 64], [34, 94], [94, 94]], 6: [[36, 30], [92, 30], [36, 64], [92, 64], [36, 98], [92, 98]],
  }
  const diceFaces = [1, 2, 3, 4, 5, 6].map((n) => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    g.fillStyle = '#fffaf0'
    g.fillRect(0, 0, 128, 128)
    g.fillStyle = n === 1 ? '#f2463a' : '#1d1a2b'
    for (const [x, y] of PIPS[n]) {
      g.beginPath()
      g.arc(x, y, n === 1 ? 17 : 12, 0, Math.PI * 2)
      g.fill()
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return new THREE.MeshToonMaterial({ map: t, gradientMap: ramp })
  })
  // BoxGeometry 的面顺序是 +x -x +y -y +z -z；放 1 6 2 5 3 4，相对两面加起来是 7
  const dice = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), [diceFaces[0], diceFaces[5], diceFaces[1], diceFaces[4], diceFaces[2], diceFaces[3]])
  dice.castShadow = true
  dice.position.set(BOARD_R + 0.36, 0.08, 0.3)
  chess.add(dice)
  /** 让某个点数朝上的旋转（欧拉角 XYZ）。 */
  const UP: Record<number, [number, number, number]> = {
    1: [0, 0, Math.PI / 2], 6: [0, 0, -Math.PI / 2], 2: [0, 0, 0], 5: [Math.PI, 0, 0], 3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0],
  }
  let chessOn = false
  let camBlend = 0
  const tweens: { t0: number; dur: number; step: (k: number) => void; done: () => void }[] = []
  /**
   * 补间动画：每帧推进一次。页面在后台时浏览器会暂停动画帧，
   * 所以再加一个定时器兜底，到时间就直接跳到终点，保证棋局不会卡住。
   */
  const tween = (dur: number, step: (k: number) => void) => new Promise<void>((resolve) => {
    const d = opts.reducedMotion ? Math.min(dur, 80) : dur
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      clearTimeout(guard)
      const i = tweens.indexOf(tw)
      if (i >= 0) tweens.splice(i, 1)
      step(1)
      resolve()
    }
    const tw = { t0: performance.now(), dur: d, step, done }
    const guard = setTimeout(done, d + 120)
    tweens.push(tw)
  })

  // ---------- 光 ----------
  scene.add(new THREE.HemisphereLight('#ffffff', '#fff1d6', 1.55))
  const sun = new THREE.DirectionalLight('#fff8ec', 1.25)
  sun.position.set(2.5, 6, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.bias = -0.0006
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 20 })
  scene.add(sun)

  // ---------- 描线后处理 ----------
  const rtColor = new THREE.WebGLRenderTarget(1, 1, { samples: 4 })
  const rtNormal = new THREE.WebGLRenderTarget(1, 1)
  rtNormal.depthTexture = new THREE.DepthTexture(1, 1)
  rtNormal.depthTexture.type = THREE.UnsignedIntType
  const normalMat = new THREE.MeshNormalMaterial()
  const post = new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: rtColor.texture }, tNormal: { value: rtNormal.texture }, tDepth: { value: rtNormal.depthTexture },
      res: { value: new THREE.Vector2() }, near: { value: camera.near }, far: { value: camera.far },
      ink: { value: new THREE.Color(C.ink) }, thick: { value: 1.3 },
    },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
      uniform sampler2D tColor,tNormal,tDepth;uniform vec2 res;uniform float near,far,thick;uniform vec3 ink;varying vec2 vUv;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      float lin(float d){float z=d*2.-1.;return 2.*near*far/(far+near-z*(far-near));}
      float D(vec2 uv){return lin(texture2D(tDepth,uv).x);}
      vec3 N(vec2 uv){return texture2D(tNormal,uv).xyz*2.-1.;}
      void main(){
        vec2 px=vUv*res;
        vec2 wob=vec2(noise(px*.045+3.1),noise(px*.045+9.7))-.5;
        vec2 uv=vUv+wob*2./res;
        vec2 o=thick*(.8+.5*noise(px*.02))/res;
        float d=D(uv);float dd=0.,nd=0.;vec3 n=N(uv);
        vec2 offs[4];offs[0]=vec2(o.x,0.);offs[1]=vec2(-o.x,0.);offs[2]=vec2(0.,o.y);offs[3]=vec2(0.,-o.y);
        for(int i=0;i<4;i++){dd+=abs(D(uv+offs[i])-d);nd+=1.-dot(n,N(uv+offs[i]));}
        float edge=max(smoothstep(.06*d,.12*d,dd),smoothstep(.28,.6,nd));
        if(texture2D(tNormal,uv).a<.5&&texture2D(tNormal,uv+offs[0]).a<.5&&texture2D(tNormal,uv+offs[2]).a<.5) edge=0.;
        vec3 col=pow(texture2D(tColor,vUv).rgb,vec3(1./2.2));
        col+=(hash(floor(px))-.5)*.03;
        col=mix(col,pow(ink,vec3(1./2.2)),edge*.95);
        gl_FragColor=vec4(col,1.);
      }`,
    depthTest: false, depthWrite: false,
  })
  const postScene = new THREE.Scene()
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post))
  let outline = true

  let camAspect = 1.6
  const CAM_A = new THREE.Vector3(), CAM_B = new THREE.Vector3(), LOOK_B = new THREE.Vector3(0, 0.95, 0.05), LOOK_M = new THREE.Vector3()
  /** 镜头在"教室"和"棋盘"之间插值：下棋时抬到桌子斜上方，整张棋盘和两边的角色都在画面里。 */
  function applyCamera() {
    const a = camAspect
    CAM_A.set(0, 2.5, a < 0.9 ? 8.4 : a < 1.2 ? 7 : 5.6)
    // 竖屏时几乎正上方往下看，棋盘才能占满画面
    CAM_B.set(0, a < 0.7 ? 6.2 : a < 0.9 ? 6.4 : a < 1.2 ? 5.7 : 4.4, a < 0.7 ? 1.3 : a < 0.9 ? 2.6 : a < 1.2 ? 3.1 : 2.6)
    const k = camBlend * camBlend * (3 - 2 * camBlend)
    camera.position.lerpVectors(CAM_A, CAM_B, k)
    LOOK_M.lerpVectors(LOOK, LOOK_B, k)
    camera.fov = (a < 1.2 ? 40 : 36) + k * 2
    camera.lookAt(LOOK_M)
    camera.updateProjectionMatrix()
  }
  /** 两位角色退到桌子后面两侧，让出棋盘，又不会被画面边缘切掉。 */
  function poseForChess() {
    const k = camBlend * camBlend * (3 - 2 * camBlend)
    xw.position.x = -1.2 - k * 0.15
    xw.position.z = 0.8 - k * 1.05
    xw.rotation.y = 0.32 + k * 0.2
    ab.position.x = 1.3 + k * 0.02
    ab.position.z = 0.6 - k * 0.95
    ab.rotation.y = -0.32 - k * 0.2
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(DPR)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // 窄屏时拉远一点，两个角色都在画面里
    const a = w / h
    camAspect = a
    applyCamera()
    const W = Math.floor(w * DPR), H = Math.floor(h * DPR)
    rtColor.setSize(W, H)
    rtNormal.setSize(W, H)
    post.uniforms.res.value.set(W, H)
    post.uniforms.thick.value = 1.15 * DPR
  }
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  resize()

  function render() {
    if (!outline) {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
      return
    }
    camera.layers.set(0)
    scene.overrideMaterial = normalMat
    scene.background = null
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(rtNormal)
    renderer.clear()
    renderer.render(scene, camera)
    camera.layers.enable(1)
    scene.overrideMaterial = null
    scene.background = BG
    renderer.setRenderTarget(rtColor)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(postScene, postCam)
  }

  // ---------- 动画状态 ----------
  const state = { xiaowen: 'idle' as Mood, abo: 'idle' as Mood, talking: null as Who | null, spark: 0 }
  let blink = { xiaowen: 2, abo: 3.3 }
  let raf = 0
  let last = performance.now()
  let t = 0
  let slow = 0
  function frame(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    // 帧率太低时自动关掉描线
    slow = dt > 1 / 24 ? slow + 1 : Math.max(0, slow - 1)
    if (slow > 60 && outline) {
      outline = false
      DPR = 1
      resize()
    }
    t += opts.reducedMotion ? dt * 0.3 : dt
    const camTarget = chessOn ? 1 : 0
    if (camBlend !== camTarget) {
      camBlend = THREE.MathUtils.clamp(camBlend + Math.sign(camTarget - camBlend) * dt * (opts.reducedMotion ? 10 : 1.6), 0, 1)
      applyCamera()
      poseForChess()
    }
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i]
      const k = Math.min(1, (now - tw.t0) / tw.dur)
      if (k >= 1) tw.done()
      else tw.step(k)
    }
    for (const seat of SEATS) {
      if (bumpT[seat] > 0) {
        bumpT[seat] = Math.max(0, bumpT[seat] - dt * 1.5)
        planes[seat].rotation.z = Math.sin(bumpT[seat] * 30) * 0.4 * bumpT[seat]
      }
    }
    const xm = state.xiaowen, am = state.abo
    // 小问：呼吸、说话时上下弹、困惑歪头、开心蹦一下、困了往下沉
    const tk = state.talking === 'xiaowen'
    xw.position.y = 0.86 + Math.sin(t * 2) * 0.01 + (tk ? Math.abs(Math.sin(t * 9)) * 0.025 : 0) + (xm === 'happy' || xm === 'aha' ? Math.abs(Math.sin(t * 5)) * 0.05 : 0)
    xwHead.rotation.z = THREE.MathUtils.lerp(xwHead.rotation.z, xm === 'confused' || xm === 'curious' ? 0.22 : xm === 'thinking' ? -0.12 : Math.sin(t * 0.8) * 0.04, 0.08)
    xwHead.rotation.x = THREE.MathUtils.lerp(xwHead.rotation.x, xm === 'sleepy' ? 0.3 : xm === 'listening' ? 0.08 : 0, 0.08)
    xwArms.forEach((a, i) => (a.position.y = 0.3 + (xm === 'aha' || xm === 'happy' ? 0.15 + Math.sin(t * 8 + i) * 0.04 : xm === 'thinking' && i === 1 ? 0.18 : 0)))
    qmM.opacity = THREE.MathUtils.lerp(qmM.opacity, xm === 'confused' || xm === 'curious' ? 1 : 0, 0.1)
    qm.position.y = 0.45 + Math.sin(t * 3) * 0.02
    state.spark = Math.max(0, state.spark - dt * 0.5)
    const lit = xm === 'aha' ? 1 : state.spark
    bulbM.opacity = THREE.MathUtils.lerp(bulbM.opacity, lit, 0.15)
    rays.forEach((r) => ((r.material as THREE.MeshBasicMaterial).opacity = bulbM.opacity))
    bulb.scale.setScalar(1 + Math.sin(t * 10) * 0.05 * bulbM.opacity)
    // 阿博：站得直，说话时点头，思考时托腮（头偏一点）
    const at = state.talking === 'abo'
    abHead.rotation.x = THREE.MathUtils.lerp(abHead.rotation.x, at ? Math.sin(t * 7) * 0.08 : am === 'thinking' ? 0.12 : 0, 0.12)
    abHead.rotation.z = THREE.MathUtils.lerp(abHead.rotation.z, am === 'thinking' ? -0.18 : Math.sin(t * 0.7) * 0.03, 0.08)
    abWing.rotation.z = at ? Math.sin(t * 5) * 0.3 : 0
    ab.position.y = 0.86 + Math.sin(t * 1.6 + 1) * 0.008
    // 眨眼、嘴型
    for (const who of ['xiaowen', 'abo'] as const) {
      const f = who === 'xiaowen' ? xwFace : abFace
      const sleepy = (who === 'xiaowen' ? xm : am) === 'sleepy'
      blink[who] -= dt
      let k = 1
      if (blink[who] < 0) {
        k = Math.abs(blink[who] + 0.08) / 0.08
        if (blink[who] < -0.16) blink[who] = 2 + Math.random() * 3
      }
      f.eyes.forEach((e) => (e.scale.y = 1.25 * (sleepy ? 0.15 : Math.min(1, Math.max(0.1, k)))))
      const talking = state.talking === who
      if (who === 'xiaowen') {
        f.o.visible = talking && Math.sin(t * 14) > 0 || xm === 'aha'
        f.mouth.visible = !f.o.visible
      }
    }
    render()
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)

  const tmpV = new THREE.Vector3()
  return {
    anchor(who) {
      const head = who === 'xiaowen' ? xwHead : abHead
      head.getWorldPosition(tmpV)
      tmpV.y += who === 'xiaowen' ? 0.42 : 0.3
      tmpV.project(camera)
      return { x: ((tmpV.x + 1) / 2) * canvas.clientWidth, y: ((1 - tmpV.y) / 2) * canvas.clientHeight, visible: tmpV.z < 1 }
    },
    setBoard(title, sub) {
      boardText = { title, sub }
      drawBoard()
      document.fonts?.load('700 92px "LXGW WenKai"').then(drawBoard).catch(() => {})
    },
    setMood(who, mood) {
      state[who] = mood
    },
    talk(who) {
      state.talking = who
    },
    spark() {
      state.spark = 1
    },
    setChess(on) {
      chessOn = on
      chess.visible = on
      deskProps.forEach((o) => (o.visible = !on))
      // 页面在后台时动画帧会暂停，镜头来不及过渡；这种情况直接切到位
      if (document.visibilityState !== 'visible' || opts.reducedMotion) {
        camBlend = on ? 1 : 0
        applyCamera()
        poseForChess()
      }
    },
    placePlanes(pos) {
      for (const seat of SEATS) planePos[seat] = pos[seat]
      for (const seat of SEATS) placePlane(seat, pos[seat])
    },
    async movePlane(seat, path) {
      const p = planes[seat]
      for (const pos of path) {
        const from = p.position.clone()
        planePos[seat] = pos
        const to = planeTarget(seat, pos)
        const h0 = p.rotation.y
        let dh = heading(seat, pos) - h0
        while (dh > Math.PI) dh -= Math.PI * 2
        while (dh < -Math.PI) dh += Math.PI * 2
        await tween(230, (k) => {
          p.position.lerpVectors(from, to, k)
          p.position.y = to.y + Math.sin(k * Math.PI) * 0.12
          p.rotation.y = h0 + dh * k
        })
      }
      // 落地后同格的飞机重新错开
      for (const o of SEATS) if (o !== seat) planes[o].position.copy(planeTarget(o, planePos[o]))
    },
    async rollDice(value) {
      const [rx, ry, rz] = UP[value]
      const spins = 2 + Math.floor(Math.random() * 2)
      const x0 = dice.rotation.x, y0 = dice.rotation.y, z0 = dice.rotation.z
      const x1 = rx + Math.PI * 2 * spins, y1 = ry + Math.PI * 2 * (spins - 1), z1 = rz + Math.PI * 2 * spins
      await tween(700, (k) => {
        const e = 1 - Math.pow(1 - k, 3)
        dice.rotation.set(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, z0 + (z1 - z0) * e)
        dice.position.y = 0.08 + Math.sin(k * Math.PI) * 0.35
      })
      dice.rotation.set(rx, ry, rz)
    },
    bump(seat) {
      bumpT[seat] = 1
    },
    setQuality(high) {
      outline = high
      DPR = high ? Math.min(devicePixelRatio, 1.75) : 1
      resize()
    },
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.dispose()
      rtColor.dispose()
      rtNormal.dispose()
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
      })
      mats.forEach((m) => m.dispose())
      boardTex.dispose()
      qTex.dispose()
      diceFaces.forEach((m) => {
        m.map?.dispose()
        m.dispose()
      })
    },
  }
}
