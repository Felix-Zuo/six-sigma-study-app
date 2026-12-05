// Each note is attached only to a matching passage sentence. Material cards remain private.
const expressions = [
  ['play it by ear', '到时候再看情况决定', '没有把安排定死时可以说 Let’s play it by ear。', 'If it rains this afternoon, we can play it by ear.'],
  ['come in handy', '正好能派上用场', '常说 something might come in handy，表示先留着，可能会需要。', 'Keep the extra copy. It might come in handy.'],
  ['follow up on', '跟进之前的事', '用 follow up on a request 或 our conversation 重新接起话题。', 'I wanted to follow up on your offer to help.'],
  ['keep things on track', '让事情按计划进行', '可用来解释某个行动如何帮助大家继续往前推进。', 'A quick check before lunch helped keep things on track.'],
  ['by heart', '熟记在心', '常和 know、learn 搭配，指熟悉到不用翻看原文。', 'After three weeks on the route, I knew it by heart.'],
  ['by the time', '到……的时候', '引出一个时间点，再说另一件事到那时已经怎么样了。', 'By the time I got there, the doors had closed.'],
  ['I figured', '我想，我原以为', '用来引出根据当时情况做出的推测。', 'I figured we had time for one more stop.'],
  ['at the time', '当时', '用来说过去某一刻你知道、相信或感受到什么。', 'At the time, I honestly thought we had another week.'],
  ['looking back', '现在回想起来', '放在句首，从今天的角度重新评价之前的事。', 'Looking back, I wish I’d asked one more question.'],
  ['before I knew it', '一转眼', '用来讲时间过得比预想快，或某个变化来得突然。', 'Before I knew it, we’d been talking for an hour.'],
  ['after a while', '过了一阵子', '讲故事时，从最初的状态过渡到后来的变化。', 'After a while, the silence felt comfortable.'],
  ['from then on', '从那以后', '前面先给出转折点，再讲由此延续下来的习惯。', 'From then on, we called each other on Sundays.'],
  ['got into the habit of', '养成了……的习惯', 'of 后接动词的 -ing 形式。讲自己的作息时很自然。', 'I got into the habit of writing down one good question a day.'],
  ['one thing led to another', '就这样一件事引出了另一件', '讲经历时可以略过中间的几个步骤，再交代结果。', 'We started talking about music, and one thing led to another.'],
  ['it turned out that', '后来才知道', '引入一个后来弄清楚、常常有点意外的事实。', 'It turned out that we’d taken the same class.'],
  ['as a result', '结果，因此', '承接前一句的原因，引出可以观察到的后果。', 'We moved the meeting online. As a result, more people could join.'],
  ['even so', '即便如此', '承认前面的情况，再说一个仍然成立的事实。', 'It was only ten minutes away. Even so, I managed to get lost.'],
  ['when it comes to', '说到……', 'to 后接名词或 -ing，用来把讨论缩小到一个方面。', 'When it comes to planning trips, my sister is the organized one.'],
  ['bring up', '提起，提出', '宾语是话题时，表示主动开启讨论，也可以说 bring it up。', 'I wasn’t sure how to bring up the schedule change.'],
  ['follow through', '把说好的事做到底', '常接 on 加承诺或计划，强调后续是否真的去做。', 'It was a good idea. We just needed to follow through on it.'],
  ['get the point across', '把意思说明白', '当对方容易误会，描述怎样让对方明白核心意思。', 'A quick sketch helped me get the point across.'],
  ['on the same page', '对事情有一致理解', '讨论分工、安排时，常说 make sure we’re on the same page。', 'Before we leave, let’s make sure we’re on the same page.'],
  ['for one thing', '其中一个原因是', '回答为什么时先给一条具体理由，稍后可以补另一条。', 'I like the early shift. For one thing, the bus is usually empty.'],
  ['on the other hand', '从另一方面看', '前面给出一种考虑，再补上另一个值得权衡的方面。', 'Living downtown costs more. On the other hand, I can walk to work.'],
  ['to some extent', '在一定程度上', '表达部分认同，后面可以说明适用范围。', 'I agree to some extent, especially for people who work from home.'],
  ['that said', '话虽如此', '用来转一下话锋，给刚说过的观点加一个限制。', 'I like working alone. That said, I miss bouncing ideas off people.'],
  ['at the same time', '同时，也要考虑到', '可以说两件事同时发生，也可以补上另一个角度。', 'I wanted to say yes. At the same time, I knew I needed a break.'],
  ['in the long run', '从长远来看', '把眼前的代价与将来可能得到的结果作比较。', 'Learning the shortcuts took time, but it helped in the long run.'],
  ['take into account', '考虑到', '明确指出作决定时要纳入哪个条件，也可以说 take something into account。', 'We need to take into account how long the bus ride takes.'],
  ['weigh the options', '权衡几个选择', '做决定前谈各个选择的利弊，可以搭配 time to。', 'I asked for a day to weigh the options.'],
  ['make room for', '为……腾出空间或时间', '可以用在日程、房间或生活安排上。', 'I dropped one evening class to make room for dinner with friends.'],
  ['take a step back', '退一步；暂时抽离一下', '遇到问题时，常用它提出先停一停、看看全局。', 'Let’s take a step back. What are we actually trying to fix?'],
  ['keep in mind', '记住，考虑到', '在给人建议时提醒一个容易忽略的条件。', 'Keep in mind that the last train leaves pretty early.'],
  ['beyond that', '除此之外；再往后', '在已经说明的范围外再补一点，或说明自己还不确定。', 'I know what I’m doing this week. Beyond that, I’m keeping things open.'],
  ['put it into practice', '把它付诸实践', 'it 可以指刚学到的建议、方法或想法。', 'The tip made sense, but I needed a chance to put it into practice.'],
  ['build on', '在……的基础上继续发展', '后面可接经验、想法或已有进展。', 'Could I build on what Maya just said?'],
  ['make the most of', '充分利用，把……过好', '后面常接时间、机会或现有条件。', 'We had one afternoon in town, so we tried to make the most of it.'],
  ['get used to', '逐渐习惯', 'to 是介词，后接名词或动词的 -ing 形式。', 'It took me a while to get used to speaking up in meetings.'],
  ['stay on top of', '随时掌握，及时处理', '后面常接消息、学习进度或不断出现的任务。', 'I keep a short list to stay on top of the little things.'],
  ['on paper', '从表面条件来看', '比较纸面条件和亲身感受时很自然。', 'On paper, the apartment was perfect. Then I heard the traffic.'],
  ['deep down', '内心深处，其实心里', '说出表面态度之下自己真正的感受。', 'I kept saying I was fine, but deep down I wanted a change.'],
  ['first thing in the morning', '早上起来第一件事', '放在动作后面说明它发生得非常早。', 'I water the plants first thing in the morning.'],
  ['gain perspective', '换个角度，看得更清楚', '描述距离、时间或交谈怎样帮你重新理解一件事。', 'Talking it through helped me gain perspective.'],
  ['smooth sailing', '进展顺利', '谈项目或生活进展时，常见 it wasn’t all smooth sailing。', 'The first week was tough, but after that it was smooth sailing.'],
  ['strike a balance', '找到平衡', '常用 strike a balance between A and B。', 'I’m trying to strike a balance between doing favors and protecting my weekends.'],
  ['get caught up in', '不知不觉陷入，顾着……', 'in 后接名词或动词的 -ing 形式。', 'I get caught up in planning and forget to enjoy the trip.'],
  ['the highlight reel', '只挑精彩片段呈现的一面', '可以把社交媒体精选出来的生活片段比作精彩集锦。', 'Online, you usually see the highlight reel of someone’s week.'],
  ['at the end of the day', '说到底，归根结底', '在陈述几种考虑后，引出最重要的一点；也可以字面指一天结束时。', 'At the end of the day, I want a job that leaves me time to cook.'],
  ['the full picture', '事情的全貌', '想说现在看到的信息不完整时，可以用 get the full picture。', 'I called her because one text didn’t give me the full picture.'],
];
export const publicReadingPhrases = expressions.map(([phrase]) => phrase);
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
export function readingPhraseCards(article) {
  const sentences = article.split(/\n+/).flatMap(paragraph =>
    Array.from(segmenter.segment(paragraph), item => item.segment.trim()).filter(Boolean));
  const cards = [];
  for (const [phrase, meaningZh, usageTip, exampleEn] of expressions) {
    const matchPhrase = new RegExp('\\b' + phrase + '\\b', 'i');
    const sourceSentence = sentences.find(sentence => matchPhrase.test(sentence));
    if (!sourceSentence) continue;
    const term = sourceSentence.match(matchPhrase)[0];
    cards.push({term, meaningZh, contextMeaning: meaningZh, sourceSentence, usageTip, exampleEn});
  }
  return cards.sort((a, b) => article.indexOf(a.sourceSentence) - article.indexOf(b.sourceSentence));
}
