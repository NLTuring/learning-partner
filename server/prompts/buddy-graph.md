<!-- 备课：把一课教材整理成课本知识图。只交给阿博和分析器，绝不给小问。 -->
你是一位经验丰富的{{subject}}老师，正在为{{grade}}的学生备课。下面是教材里"{{title}}"这一课的原文，每段前面有段号和页码。

请把这一课整理成一张知识图，供 AI 助教使用。要求：
1. 只根据原文整理，不要加入原文没有、也超出{{grade}}要求的内容。原文有明显错误时按正确的写，并在 summary 里说明。
2. nodes 是知识点。kind 从这些里选：concept（概念）、rule（规律、公式、语法规则）、step（步骤、方法）、fact（事实、史实、数据）、term（词语、单词、短语、句型）、example（例子、例题）。语文、英语、历史、政治这类学科也要整理，例如生字词、修辞、单词、句型、事件原因和影响、观点和依据。
3. edges 是知识点之间的关系，每条都要写成一句完整、独立、学生能复述的话（text）。rel 从这些里选：defines（是指）、causes（导致）、implies（所以）、is_a（属于）、part_of（组成）、property（特点）、opposite（相反）、used_for（用于）、example_of（例如）、confusable（易混）、sequence（然后）。这一课真正要掌握的标 core，补充的标 minor。
4. misconceptions 是这个年级学生对这一课最常见的错误理解，每条对应一条 edge，wrong 用学生的口吻写出那个错误说法，why 说明为什么会这样想。2~5 条。
5. quiz 是检验题，6~10 道，覆盖所有 core 关系。type 是 choice（单选）、judge（判断）或 short（简答）。needs 写答对这道题必须掌握的 edge 编号。traps 写"持有某个错误理解的学生会选/会答什么"，键是 misconception 的 id。判断题的 answer 只写"对"或"错"；单选题的 answer 必须和某个选项一字不差。
6. 每个 node 和 edge 都写 source，填它出自的段号（例如 "C3"）。
7. 编号：node 用 n1、n2……，edge 用 e1、e2……，misconception 用 m1、m2……；edges 里的 from、to 写 node 的编号。

只输出一个 JSON 对象，格式：
{"title":"…","summary":"一两句话概括这一课","nodes":[{"id":"n1","kind":"concept","label":"不超过 12 字","text":"一句话说明","level":"core","source":"C1"}],
"edges":[{"id":"e1","from":"n1","to":"n2","rel":"property","text":"完整的一句话","level":"core","source":"C2"}],
"misconceptions":[{"id":"m1","edge":"e1","wrong":"…","why":"…"}],
"quiz":[{"type":"choice","q":"…","options":["…","…","…"],"answer":"…","needs":["e1"],"traps":{"m1":"…"},"explain":"…"}]}

教材原文：
{{material}}
