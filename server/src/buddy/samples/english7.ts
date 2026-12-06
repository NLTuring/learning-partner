import { c, j, p, type SampleBookSrc } from './build'

export const english7: SampleBookSrc = {
  id: 'sample-english-7a', title: '英语 七年级上册（示例）', subject: 'english', grade: 7,
  lessons: [
    {
      title: 'Unit 1 be 动词',
      intro: 'be 动词有 am、is、are 三种形式，用哪一个要跟着主语变。',
      points: [
        p('主语是 I', '主语是 I 时，be 动词用 am，例如 I am a student'),
        p('主语是单数', '主语是 he、she、it 或单个的人和物时，be 动词用 is'),
        p('主语是复数', '主语是 you、we、they 或复数名词时，be 动词用 are'),
        p('be 动词的否定句', 'be 动词的否定句在 be 后面加 not，例如 She is not at home'),
        p('be 动词的疑问句', 'be 动词的一般疑问句把 be 提到句首，例如 Are you Tom?', 'sequence', true),
      ],
      wrong: [[3, '和一个人说话时，you 是一个人，所以要说 you is', '按“一个人用 is”去套 you']],
      quiz: [
        c('I ___ a student.', ['am', 'is', 'are', 'be'], 0, [1]),
        c('My friends ___ in Class 2.', ['am', 'is', 'are', 'be'], 2, [3]),
        c('___ you a new student?', ['Am', 'Is', 'Are', 'Do'], 2, [3, 5], { 1: 1 }),
        j('“She are my sister.” 这句话是正确的', false, [2]),
        j('be 动词的否定句在 be 后面加 not', true, [4]),
      ],
    },
    {
      title: 'Unit 2 名词的复数',
      intro: '可数名词表示两个或两个以上时要用复数形式，变化规则要分情况记。',
      points: [
        p('一般名词的复数', '一般名词变复数直接在词尾加 s，例如 book 变成 books'),
        p('s、x、sh、ch 结尾的名词', '以 s、x、sh、ch 结尾的名词变复数加 es，例如 box 变成 boxes'),
        p('辅音字母加 y 结尾的名词', '以辅音字母加 y 结尾的名词，变 y 为 i 再加 es，例如 baby 变成 babies'),
        p('不规则名词', '有些名词的复数是不规则的，例如 child 变成 children，man 变成 men'),
        p('不可数名词', '不可数名词没有复数形式，例如 water、milk'),
      ],
      wrong: [
        [3, 'boy 也要变 y 为 i，写成 boies', '没注意 y 前面是元音字母'],
        [5, '水很多的时候可以说 waters', '用中文“很多”的感觉去加 s'],
      ],
      quiz: [
        c('book 的复数是', ['book', 'books', 'bookes', 'bookies'], 1, [1]),
        c('box 的复数是', ['boxs', 'boxes', 'boxies', 'box'], 1, [2]),
        c('boy 的复数是', ['boys', 'boies', 'boyes', 'boy'], 0, [3], { 1: 1 }),
        j('child 的复数是 childs', false, [4]),
        j('milk 是不可数名词，没有复数形式', true, [5], 2),
      ],
    },
    {
      title: 'Unit 3 一般现在时',
      intro: '一般现在时表示经常发生的动作或现在的状态。主语是第三人称单数时，动词要变化。',
      points: [
        p('一般现在时的用法', '一般现在时表示经常发生的动作或习惯，常和 every day、usually 连用'),
        p('第三人称单数的动词', '主语是第三人称单数时，动词要加 s 或 es，例如 He plays football'),
        p('have 的变化', '主语是第三人称单数时，have 要变成 has'),
        p('第三人称单数的否定句', "主语是第三人称单数的否定句用 does not，后面的动词用原形，例如 He doesn't like milk"),
        p('第三人称单数的疑问句', '主语是第三人称单数的一般疑问句用 Does 开头，后面的动词用原形', 'sequence'),
      ],
      wrong: [[4, "He doesn't likes apples，动词还要加 s", '以为第三人称单数的动词什么时候都要加 s']],
      quiz: [
        j('一般现在时常和 every day、usually 连用', true, [1]),
        c('My brother ___ basketball every day.', ['play', 'plays', 'playing', 'is play'], 1, [2]),
        c('She ___ like milk.', ["don't", "doesn't", "isn't", 'not'], 1, [4]),
        c('___ he have a pen?', ['Do', 'Does', 'Is', 'Are'], 1, [5]),
        j("“He doesn't likes apples.” 这句话是正确的", false, [4], 1),
        j('主语是第三人称单数时，have 要变成 has', true, [3]),
      ],
    },
    {
      title: 'Unit 4 冠词 a、an 和 the',
      intro: 'a 和 an 都表示“一个”，用哪一个看后面单词的第一个音；特指的时候用 the。',
      points: [
        p('a 的用法', '以辅音音素开头的单词前用 a，例如 a book'),
        p('an 的用法', '以元音音素开头的单词前用 an，例如 an apple'),
        p('a 和 an 怎么选', '用 a 还是 an 要看第一个音，不看第一个字母，例如 an hour、a useful book'),
        p('the 的用法', '特指某个或某些人和物时用 the', 'property', true),
      ],
      wrong: [[3, 'useful 以元音字母 u 开头，所以要说 an useful book', '只看了字母，没听发音']],
      quiz: [
        c('There is ___ book on the desk.', ['a', 'an', 'two', '不填'], 0, [1]),
        c('This is ___ orange.', ['a', 'an', 'the', '不填'], 1, [2]),
        c('It is ___ useful book.', ['a', 'an', 'the', '不填'], 0, [3], { 1: 1 }),
        c('I waited for ___ hour.', ['a', 'an', 'two', '不填'], 1, [3]),
        j('特指某个东西时用 the', true, [4]),
      ],
    },
  ],
}
