import type { KsbDocument, Slide, SlideObject } from './types'
import { SLIDE_H, SLIDE_W } from './types'
import {
  PALETTE, createChart, createCode, createShape, createSlide, createTable, createText, emptyDocument, textStyle, uid,
} from './factory'
import { NUMBER_FONT } from './fonts'

/**
 * スライドのテンプレート。選ぶたびに新しいIDで作り直す。
 * 余白は左右 132、見出しの小ラベルは y=120 にそろえている。
 */

/** 左右の余白 */
export const MARGIN = 132
/** 見出しの小ラベルの位置（いちばん上の文字） */
export const TOP = 120
const M = MARGIN
const W = SLIDE_W - M * 2

const kicker = (text: string, y = TOP) =>
  createText(M, y, { w: 900, h: 40, text, style: textStyle({ fontSize: 26, fontWeight: 700, color: PALETTE.accent, fontFamily: NUMBER_FONT }) })

const title = (text: string, y = 190, fontSize = 72) =>
  createText(M, y, { w: W, h: 110, text, style: textStyle({ fontSize, fontWeight: 700, lineHeight: 1.3 }) })

const body = (text: string, x: number, y: number, w: number, patch = {}) =>
  createText(x, y, { w, h: 200, text, style: textStyle({ fontSize: 36, lineHeight: 1.7, color: PALETTE.ink, ...patch }) })

/** 番号・見出し・本文をまとめたカード（グループ） */
const card = (x: number, n: string, head: string, text: string, y = 560): SlideObject[] => {
  const groupId = uid()
  return [
    createShape('rect', x, y, 520, 360, { groupId }),
    createText(x + 48, y + 48, { groupId, w: 424, h: 36, text: n, style: textStyle({ fontSize: 24, fontWeight: 700, color: PALETTE.accent, fontFamily: NUMBER_FONT }) }),
    createText(x + 48, y + 120, { groupId, w: 424, h: 68, text: head, style: textStyle({ fontSize: 48, fontWeight: 700, lineHeight: 1.4 }) }),
    createText(x + 48, y + 208, { groupId, w: 424, h: 96, text, style: textStyle({ fontSize: 30, color: PALETTE.muted, lineHeight: 1.6 }) }),
  ]
}

/** 初回起動時に表示するサンプル */
export const sampleDocument = (): KsbDocument => ({
  ...emptyDocument(),
  title: 'はじめてのスライド',
  slides: [
    {
      ...createSlide([
        createShape('rect', M, 340, 96, 10, { fill: PALETTE.accent, radius: 5 }),
        kicker('KSB'),
        createText(M, 390, { w: 1600, h: 300, text: 'シンプルなスライド。\n情熱的な発表。', style: textStyle({ fontSize: 120, fontWeight: 900, lineHeight: 1.2 }) }),
        createText(M, 760, { w: 1400, h: 60, text: 'ダブルクリックで文字を編集できます', style: textStyle({ fontSize: 40, color: PALETTE.muted }) }),
      ]),
      notes: '表紙。ここに話す内容をメモできます。',
    },
    createSlide([
      kicker('02 — 方針'),
      createText(M, 190, { w: 1500, h: 240, text: '文章をつかんで、\nキレイに並べる', style: textStyle({ fontSize: 88, fontWeight: 700, lineHeight: 1.3 }) }),
      ...card(M, '01', '書く', '表もグラフもコードも書ける'),
      ...card(700, '02', '並べる', '端・中央・等間隔に吸い付く'),
      ...card(1268, '03', '見せる', 'ワンクリックでそのまま発表'),
    ]),
  ],
})

/** 自己紹介の右半分：項目名と中身 */
const PROFILE_X = 1020
const PROFILE = [
  ['所属', '会社名・チーム名'],
  ['肩書き', 'エンジニア'],
  ['好きな技術', 'TypeScript, React'],
  ['GitHub', '@username'],
  ['Twitter', '@username'],
]

/** シネスコの帯。目にやさしい、黒より少し明るい炭色 */
const CINEMA_BAND = '#2F2E36'

interface Layout {
  id: string
  name: string
  make: () => Slide
}

export const LAYOUTS: Layout[] = [
  { id: 'blank', name: '白紙', make: () => createSlide() },
  {
    id: 'cover',
    name: '表紙',
    make: () =>
      createSlide([
        kicker('PROJECT NAME'),
        createShape('rect', M, 340, 96, 10, { fill: PALETTE.accent, radius: 5 }),
        createText(M, 390, { w: 1600, h: 300, text: 'タイトル', style: textStyle({ fontSize: 120, fontWeight: 900, lineHeight: 1.2 }) }),
        createText(M, 760, { w: 1400, h: 60, text: 'サブタイトル・発表者名・日付', style: textStyle({ fontSize: 40, color: PALETTE.muted }) }),
      ]),
  },
  {
    id: 'toc',
    name: 'お品書き',
    make: () =>
      createSlide([
        kicker('CONTENTS'),
        title('お品書き'),
        ...['ひとつめの話題', 'ふたつめの話題', 'みっつめの話題', 'よっつめの話題'].flatMap((text, i) => [
          createText(M, 400 + i * 130, { w: 140, h: 72, text: String(i + 1).padStart(2, '0'), style: textStyle({ fontSize: 48, fontWeight: 700, color: PALETTE.accent, fontFamily: NUMBER_FONT }) }),
          createText(M + 160, 400 + i * 130, { w: 1300, h: 72, text, style: textStyle({ fontSize: 48, fontWeight: 700 }) }),
        ]),
      ]),
  },
  {
    id: 'profile',
    name: '自己紹介',
    make: () =>
      createSlide([
        createText(PROFILE_X, 200, { w: SLIDE_W - M - PROFILE_X, h: 130, text: '名前', style: textStyle({ fontSize: 96, fontWeight: 900, lineHeight: 1.3 }) }),
        createShape('rect', PROFILE_X, 360, 96, 10, { fill: PALETTE.accent, radius: 5 }),
        ...PROFILE.flatMap(([label, value], i) => [
          createText(PROFILE_X, 434 + i * 100, { w: 240, h: 54, text: label, style: textStyle({ fontSize: 28, fontWeight: 700, color: PALETTE.muted }) }),
          createText(PROFILE_X + 260, 426 + i * 100, { w: SLIDE_W - M - PROFILE_X - 260, h: 54, text: value, style: textStyle({ fontSize: 36 }) }),
        ]),
      ]),
  },
  {
    id: 'section',
    name: '章の区切り',
    make: () => ({
      ...createSlide([
        createText(M, 300, { w: 800, h: 240, text: '01', style: textStyle({ fontSize: 200, fontWeight: 700, color: PALETTE.accent, fontFamily: NUMBER_FONT, lineHeight: 1.1 }) }),
        createText(M, 560, { w: W, h: 130, text: '章のタイトル', style: textStyle({ fontSize: 96, fontWeight: 900, lineHeight: 1.25 }) }),
        createText(M, 720, { w: 1300, h: 60, text: 'この章で話すことを一言で', style: textStyle({ fontSize: 40, color: PALETTE.muted }) }),
      ]),
      background: PALETTE.soft,
    }),
  },
  {
    id: 'title-body',
    name: 'タイトルと本文',
    make: () =>
      createSlide([
        kicker('01 — 見出し'),
        title('伝えたいことを一文で'),
        body('・ひとつめのポイント\n・ふたつめのポイント\n・みっつめのポイント', M, 400, 1400),
      ]),
  },
  {
    id: 'two-col',
    name: '2カラム',
    make: () =>
      createSlide([
        kicker('02 — 比較'),
        title('ふたつを並べて比べる'),
        createText(M, 420, { w: 776, h: 60, text: 'これまで', style: textStyle({ fontSize: 44, fontWeight: 700 }) }),
        body('説明の文章。\n簡潔に。', M, 500, 776, { color: PALETTE.muted }),
        createText(M + 776 + 104, 420, { w: 776, h: 60, text: 'これから', style: textStyle({ fontSize: 44, fontWeight: 700, color: PALETTE.accent }) }),
        body('説明の文章。\n簡潔に。', M + 776 + 104, 500, 776, { color: PALETTE.muted }),
      ]),
  },
  {
    id: 'cards',
    name: '3つのカード',
    make: () =>
      createSlide([
        kicker('03 — 要点'),
        title('大事なことは3つ'),
        ...card(M, '01', 'ひとつめ', '短い説明を書く。', 480),
        ...card(700, '02', 'ふたつめ', '短い説明を書く。', 480),
        ...card(1268, '03', 'みっつめ', '短い説明を書く。', 480),
      ]),
  },
  {
    id: 'number',
    name: '大きな数字',
    make: () =>
      createSlide([
        kicker('04 — 結果'),
        createText(M, 300, { w: W, h: 330, text: '87%', style: textStyle({ fontSize: 280, fontWeight: 700, color: PALETTE.accent, fontFamily: NUMBER_FONT, lineHeight: 1.1 }) }),
        createText(M, 680, { w: 1400, h: 70, text: 'この数字が意味することを一文で', style: textStyle({ fontSize: 48, fontWeight: 700 }) }),
        createText(M, 780, { w: 1400, h: 50, text: '出典・補足', style: textStyle({ fontSize: 30, color: PALETTE.muted }) }),
      ]),
  },
  {
    id: 'impact',
    name: 'インパクト',
    make: () =>
      createSlide([
        createText(M, 210, { w: W, h: 660, text: '夢は\nでっかく', style: textStyle({ fontSize: 300, fontWeight: 900, lineHeight: 1.1, align: 'center' }) }),
      ]),
  },
  {
    id: 'quote',
    name: '引用',
    make: () =>
      createSlide([
        createText(M, 180, { w: 300, h: 260, text: '“', style: textStyle({ fontSize: 280, fontWeight: 700, color: PALETTE.accent, fontFamily: NUMBER_FONT, lineHeight: 1 }) }),
        createText(M, 430, { w: 1500, h: 200, text: '大いなる力には、\n大いなる責任が伴う。', style: textStyle({ fontSize: 72, fontWeight: 700, lineHeight: 1.45 }) }),
        createText(M, 720, { w: 1200, h: 50, text: '— 名前・肩書き', style: textStyle({ fontSize: 36, color: PALETTE.muted }) }),
      ]),
  },
  {
    id: 'code',
    name: 'コード',
    make: () =>
      createSlide([
        kicker('05 — 実装'),
        title('コードで説明する', 190, 64),
        createCode(M, 380, {
          w: W,
          code: "import { useState } from 'react'\n\nexport function Counter() {\n  const [count, setCount] = useState(0)\n  return <button onClick={() => setCount(count + 1)}>{count}</button>\n}",
          language: 'typescript',
        }),
      ]),
  },
  {
    id: 'table',
    name: '表',
    make: () =>
      createSlide([
        kicker('06 — 比較'),
        title('表で比べる', 190, 64),
        createTable(M, 380, 4, 3, {
          w: W,
          rows: [
            ['項目', 'A案', 'B案'],
            ['費用', '低い', '高い'],
            ['期間', '3か月', '1か月'],
            ['リスク', '小さい', '中くらい'],
          ],
        }),
      ]),
  },
  {
    id: 'chart',
    name: 'グラフ',
    make: () =>
      createSlide([
        kicker('07 — 推移'),
        title('数字の変化を見せる', 190, 64),
        createChart(M, 360, 'bar', { w: W, h: 600 }),
      ]),
  },
  {
    id: 'cinema',
    name: 'シネスコ',
    make: () =>
      createSlide([
        // 上 15%・下 10% の帯
        createShape('rect', 0, 0, SLIDE_W, 162, { fill: CINEMA_BAND, radius: 0 }),
        createShape('rect', 0, SLIDE_H - 108, SLIDE_W, 108, { fill: CINEMA_BAND, radius: 0 }),
      ]),
  },
  {
    id: 'end',
    name: '結び',
    make: () =>
      createSlide([
        createText(M, 420, { w: W, h: 140, text: 'ありがとうございました', style: textStyle({ fontSize: 96, fontWeight: 900, align: 'center' }) }),
        createText(M, 600, { w: W, h: 60, text: '連絡先・URL', style: textStyle({ fontSize: 40, color: PALETTE.muted, align: 'center' }) }),
      ]),
  },
]
