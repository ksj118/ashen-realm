/**
 * 6단계 — 살아 있는 서버.
 *
 * 규칙(0원·규칙/대사 풀 기반):
 *  - 가상 모험가 18명이 서버 안에서 사냥·채광·강화·낚시·보스·거래를 실제로 '일으킨다'.
 *  - 대사는 그 모험가가 방금 실제로 한 일에서만 나온다(하지 않은 일을 말하지 않는다).
 *  - 서버 확성기는 고강(+10 이상) 성공·파괴, 최상위 보스 처치, 전설 채광·대어에서만, 최소 5분 간격.
 *  - 거래소: 봇도 자기 지갑·재료·장비만 쓴다(무한 골드 없음). 기준 시세는 실제 유저 체결만.
 *  - 50ms Actor 시뮬레이션과 분리된 1초 타이머 하나. DB 쓰기는 채팅·매물 정도뿐이다.
 */
import { randomUUID } from 'node:crypto';
import * as C from '../../../packages/core/src/content';
import * as ENH from '../../../packages/core/src/enhance';
import type { Db } from './db';
import { ledger } from './domain';
import { v3BotBuy, v3BotList } from './v3_market';

export type Persona = 'enhancer' | 'gatherer' | 'fisher' | 'boss' | 'collector' | 'trader' | 'newbie' | 'mute';

export interface BotDef {
  id: string;
  name: string;
  persona: Persona;
  gender: 'm' | 'f';
  hair: string;
  outfit: string;
  face: string;
  weapon: string;
  region: string;
  wallet: number;
}

const b = (
  n: number,
  name: string,
  persona: Persona,
  gender: 'm' | 'f',
  hair: string,
  outfit: string,
  weapon: string,
  region: string,
  wallet: number,
): BotDef => ({ id: `bot_${n}`, name, persona, gender, hair, outfit, face: 'a', weapon, region, wallet });

/** 가상 모험가 18명 — 이름·직업·외형·성격이 전부 다르다. */
export const BOTS: BotDef[] = [
  b(1, '새벽검', 'enhancer', 'm', 'a', 'b', 'greatsword', 'abyss', 26000),
  b(2, '물비늘', 'fisher', 'f', 'c', 'a', 'longbow', 'crystal', 18000),
  b(3, '철무덤', 'gatherer', 'm', 'b', 'c', 'mace', 'crystal', 21000),
  b(4, '달빛상인', 'trader', 'f', 'a', 'c', 'grimoire', 'gate', 27000),
  b(5, '잿불사냥꾼', 'boss', 'm', 'c', 'c', 'greatsword', 'abyss', 23000),
  b(6, '유리잎', 'gatherer', 'f', 'b', 'a', 'staff', 'forest', 12000),
  b(7, '한겨울밤', 'collector', 'f', 'c', 'b', 'twin', 'plateau', 19000),
  b(8, '붉은모루', 'enhancer', 'm', 'a', 'c', 'mace', 'gate', 24000),
  b(9, '고요한손', 'mute', 'm', 'b', 'a', 'twin', 'crystal', 15000),
  b(10, '별빛노을', 'fisher', 'f', 'a', 'b', 'longbow', 'plateau', 17000),
  b(11, '단단한돌', 'gatherer', 'm', 'c', 'b', 'greatsword', 'plateau', 16000),
  b(12, '밤새는개미', 'newbie', 'f', 'b', 'c', 'twin', 'forest', 13000),
  b(13, '초보탈출중', 'newbie', 'm', 'a', 'a', 'longbow', 'gate', 12000),
  b(14, '서리송곳니', 'boss', 'f', 'c', 'c', 'twin', 'abyss', 22000),
  b(15, '은빛갈기', 'collector', 'm', 'b', 'b', 'staff', 'plateau', 20000),
  b(16, '검은진흙', 'mute', 'm', 'c', 'a', 'mace', 'crystal', 14000),
  b(17, '하루세판', 'boss', 'f', 'a', 'c', 'grimoire', 'plateau', 21000),
  b(18, '노을지기', 'trader', 'f', 'b', 'a', 'staff', 'gate', 25000),
];

const BOT_BY_ID: Record<string, BotDef> = Object.fromEntries(BOTS.map((x) => [x.id, x]));
export const botName = (id: string): string => BOT_BY_ID[id]?.name ?? '모험가';

// --------------------------------------------------------------------------- 운영 비서 '하나코'
/**
 * 인게임 하나코 — 아셴 렐름 운영 비서.
 * - 일반 모험가 18명과 섬이는 NPC(랭킹·거래소·근접 모험가 목록에서는 제외).
 * - 실제로 일어난 일(강화·보스·대어)에만 짧게 반응하고, 평상시 팁은 6~13분에 한 번만.
 * - 확성기·도배 없이 '전체' 채팅에만 남긴다(쿨다운 90초).
 */
export const HANAKO: BotDef = {
  id: 'npc_hanako',
  name: '하나코',
  persona: 'mute',
  gender: 'f',
  hair: 'b',
  outfit: 'c',
  face: 'a',
  weapon: 'grimoire',
  region: 'gate',
  wallet: 4000,
};

const HANAKO_TIPS = [
  '자동 사냥은 AUTO ON! 직접 WASD·화살표나 화면 드래그로 조종하면 손컨 보너스로 골드·드랍률이 +35% 올라요.',
  '스킬 단축키는 1·2·3·4, 이동은 WASD와 방향키 둘 다 돼요.',
  '보스가 빨간 장판을 그리면 밖으로 이동해 피하고, 브레이크 게이지를 채워 무력화 타임에 폭딜하세요!',
  '거래소 상단 필터에서 스킬잼·보조잼·스킨조각·방지권·비약을 골라 볼 수 있어요. 수수료는 10%예요.',
  '스킨은 외형(룩)과 성능(스탯) 슬롯이 따로라 최애 옷을 입고 최고 등급 스탯을 받을 수 있어요.',
  '사냥 탭의 《심연의 균열》은 1~100단 타임어택! 3분 안에 보스를 격파하면 클리어 타임이 기록되고 장비가 쏟아져요.',
  '같은 잼을 3·5·10·20개 모으면 Lv.1→5로 성장해요. 상점은 기본 잼만 팔아요.',
  '고티어 사냥터는 물약을 주기적으로 소모하고, 다 떨어지면 달빛 초원으로 자동 복귀해요(손실 없음).',
  '보조잼은 스킬당 2칸, 총 8칸! 화염·빙결·번개·검술 정체성으로 조합해 보세요.',
];

const HANAKO_LINES: Record<string, string[]> = {
  welcome: ['아셴 렐름에 오신 걸 환영해요! 사냥 탭에서 바로 시작하면 돼요~', '새 모험가님 반가워요! 스킬은 1·2·3·4, 이동은 WASD·방향키예요.'],
  enhance_up: ['강화 성공 축하드려요! 오늘 손이 좋으신가 봐요~', '방금 그 강화, 소리만 들어도 기분 좋네요. 축하합니다!', '강화 성공이요! 이 기세로 한 단계 더 가 볼까요?'],
  enhance_fail: ['아이고, 강화가 미끄러졌네요. 장인의 기운은 쌓였으니 다음에 붙어요!', '실패해도 천장이 있으니 너무 상심 마세요. 방지권을 챙겨 보세요!'],
  boss_win: ['보스 처치 축하드려요! 패턴 다 읽으셨네요.', '그 보스 잡으셨다니 대단해요. 오늘 기록 남겨 두세요~', '클리어! 다음 보스도 응원할게요.'],
  skin_new: ['새 스킨 획득 축하드려요! 코디 한 벌 늘었네요~', '우와, 새 스킨이요! 외형 슬롯에 장착해 보세요.'],
  rush_record: ['《심연의 균열》 {d} 돌파! 손이 바빴겠어요~', '균열 {d} 클리어 타임 축하드려요! 다음 단수도 노려 보세요.'],
  legend_gear: ['전설 장비 획득 축하드려요! 옵션 한 번 확인해 보세요~', '우와, {d} 획득이요! 장착하면 전투력이 확 오를 거예요.', '전설 장비라니, 오늘 운이 아주 좋으시네요!'],
  gate_clear: ['관문 보스 첫 격파 축하드려요! {d}이 열렸어요~', '관문 정복! 이제 {d}에서 더 좋은 장비를 노려 보세요.', '{d} 개방! 다음 관문도 천천히 도전해 보세요.'],
  rift_high: ['{d} 돌파 대단해요! 빌드 조합이 통했네요.', '{d} 클리어 축하드려요! 증강 선택이 좋았어요.', '높은 단수 클리어라니 정말 대단해요!'],
  big_fish: ['대어 축하드려요! 낚시대가 휘는 소리가 좋았죠?', '그 크기면 오늘 최고 기록감이에요!'],
  level: ['레벨 업 축하드려요! 새 스킬도 하나 열렸을 거예요.', '성장 속도가 좋네요. 이대로 쭉 가시면 됩니다!'],
};

// v3.2 — 조합형 문장 부품 + 닉네임별 말버릇 (같은 말 반복 방지)
const COMP_PREFIX = ['ㅋㅋㅋ', 'ㄷㄷ', '헐', '오', '아', 'ㅎㅎ', '와', '음', '잠깐', '오오', '리얼', '미친'];
const BOT_QUIRKS: Record<string, string[]> = {
  새벽검: ['모루 앞 대기 중…', '오늘도 강화 각 보임', '+10 가즈아 ㅋㅋ', '파편 좀 모아야겠다', '손 떨려서 못 두드리겠음'],
  붉은모루: ['방금 한 번 터짐 ㅋㅋ', '천장까지 몇 번 남았지', '강화석 12개 남음', '방지권 없는 사람 손', '모루가 차갑다 오늘'],
  물비늘: ['입질 안 오면 딴짓함', '대어 뜨면 스샷 각', '물약 재료 캐는 중', '장력 조절 어렵다 진짜'],
  별빛노을: ['낚시대 접고 사냥 갈까', '새벽엔 잘 잡히는데', '도감 한 칸 남았음', '고기 좀 남았나'],
  철무덤: ['광석 리젠 확인 중', '채광 소리 좋다', '철광석 더 캐야지', '곡괭이 닳았네'],
  유리잎: ['숲 자리 좋네', '나무 캐면서 채팅 봄', '드랍률 옵션 체감됨', '약초만 잔뜩 먹음'],
  달빛상인: ['시세 확인 중 ㅋㅋ', '장비 매물 찾는 중', '수수료 아깝다 진짜', '오늘 뭐 사야 잘 샀다는 소리 듣나'],
  잿불사냥꾼: ['재의 군주 패턴 다 외웠음', '브레이크 때 궁 몰아야지', '오늘 균열 몇 단까지 가보나', '장판 한 대 맞았음 ㅋㅋ'],
  하루세판: ['한 판만 더!', '아직 균열 남았음', '오늘 세 판째 ㅋㅋ', '이번 판은 각 좋다'],
  한겨울밤: ['이 코디 어때?', '전설 장비 옵션 뭐가 좋음?', '다이아 모으는 중', '스킨 하나 더 나왔으면'],
  은빛갈기: ['장비 각인 보는 재미가 있음', '옵션 잘 붙은 거 나오면 진짜 좋음', '희귀 반지 하나 먹었음 ㅋㅋ'],
  서리송곳니: ['2페이즈가 빡세', '보스한테 두 번 연속 죽음…', '손컨으로 피하면서 쳐야 됨'],
  밤새는개미: ['이제 막 20렙 됐어요', '관문 보스 어디서 잡아요?', '장비는 어디서 나와요?', 'ㅎㅇㅎㅇ 처음 왔어요'],
  초보탈출중: ['손컨 연습 중이에요', '장비 카테고리 생긴 거 봤어요', '자사 어떻게 켜는 거예요?'],
  노을지기: ['거래소에 장비 많이 풀렸네', '강화석 사재기 중 ㅋㅋ', '전설 장비 시세 궁금하다'],
  단단한돌: ['광석 값 좀 올랐으면', '채광 숙련도 언제 오르는 거임'],
  고요한손: ['ㅇㅇ', '그렇네', 'ㄱㄱ'],
  검은진흙: ['ㅋㅋ', '오', 'ㄴㄴ'],
  하루세판2: ['한 판 더 ㅋㅋ'],
};
const COMP_QUIRKS: Record<Persona, string[]> = {
  enhancer: ['+10 가즈아 ㅋㅋ', '강화석 또 모자라네', '천장까지 몇 번?', '오늘 모루 각 좋은데?', '방금 한 번 터짐 ㅋㅋ'],
  gatherer: ['광석 좀 캐야지', '여기 리젠 빠르네', '재료 남으면 거래소에 올린다', '약초 안 나오네 ㅋㅋ'],
  fisher: ['입질 타이밍 언제 오냐', '고기 좀 모였음', '대어 각 보이는데', '낚시대 접을까 ㅋㅋ'],
  boss: ['브레이크 게이지 차오르네', '한 판만 더 돌리고 자야지', '관문 보스 한 번 가볼까', '균열 이번 판은 각 좋다'],
  collector: ['전설 장비 옵션 뭐 붙었어?', '오 전설 먹음?', '코디 하나 더 나왔으면', '스킨 조각 모으는 중'],
  trader: ['시세 확인해 봐야지', '거래소에 뭐 나왔나', '수수료 10% 아깝다', '강화석 값 좀 보자'],
  newbie: ['질문 있는데 채팅에 물어봐도 돼요?', '레벨업 빨리 하고 싶다', '장비는 어디서 파밍해요?', 'ㅎㅇㅎㅇ'],
  mute: ['ㅇㅇ', 'ㅋㅋ', '오', 'ㄱㄱ'],
};

// --------------------------------------------------------------------------- 대사 풀
/** 평상시 잡담 — 실제 게임 채팅처럼 짧고, 모든 문장에 웃음이나 질문을 붙이지 않는다. */
const LINES: Record<Persona, string[]> = {
  enhancer: [
    '아 또 터짐 ㅋㅋ',
    '이번엔 붙어라 제발',
    '+10 가즈아',
    '강화비가 장비값보다 비싸네',
    '방금 +12 붙음 ㄷㄷ',
    '쉬었는데 왜 자꾸 터져',
    '오늘은 여기까지 하는 게 맞다',
    '모루 앞에서 30분째 고민 중',
    '파편 모자라서 못 두드리겠음',
    'ㅋㅋㅋ 또 9강에서 멈춤',
    '천장까지 몇 번 남았지',
    '강화석 다 떨어졌다',
    '방지권 있으신 분??',
    '오늘 강화 운 좋은데?',
    '이거 붙으면 밥값은 뽑겠지',
    '손 떨려서 못 누르겠음 ㅋㅋ',
  ],
  gatherer: [
    '철광석 자리 비었네',
    '오늘 광석 잘 나오는 듯',
    '채광 숙련도 올리는 중',
    '보석 하나 먹었다',
    '여기 젬 나오는 자리 맞지?',
    '재료 남으면 거래소에 올려둠',
    '나무 캐는 게 은근 돈이 되네',
    '약초가 제일 안 나옴',
    '사냥터 자리 어디가 좋음?',
    '아 여기 광석 리젠 빠르네',
    '채광 하다가 잠깐 폰 봄 ㅋㅋ',
    '강화석 은근 잘 모이네',
    '드랍률 옵션 끼니까 체감된다',
    '이 지역 몹 배치 어렵네',
  ],
  fisher: [
    '오늘 낚시 왜 이래',
    '대어 뜨면 일단 스샷부터',
    '장력 조절이 어렵네',
    '물고기 도감 다 채우고 싶다',
    '새벽엔 잘 잡히는데',
    '이번엔 놓쳤다 아쉽',
    '입질 오는 타이밍이 다르네',
    'ㅋㅋㅋ 물고기 도망침',
    '낚시 3연속 실패 중',
    '물약 만들려면 고기가 부족해',
    '자사 돌려놓고 자야지',
    '아 오늘 입질 안 오네…',
    '생활 숙련도 언제 오르는 거임',
    '대어 각 보이는데',
  ],
  boss: [
    '재의 군주 패턴 다 외웠음',
    '손컨이 확실히 재밌네',
    '3분대 찍어보자',
    '장판만 피하면 됨',
    '오늘은 보스만 돌 거임',
    '2페이즈에서 자꾸 죽는다',
    '브레이크 타이밍만 잡으면 됨',
    '균열 10단 빡세네',
    '관문 보스 피통 실화냐',
    '아 장판에 한 대 맞음 ㅋㅋ',
    '브레이크 터지면 쾌감 미침',
    '오늘 균열 몇 단까지 갈 수 있으려나',
    '초원 수호골렘 잡고 폐광 갈 준비 완료',
    '보스한테 두 번 연속 죽었음…',
    '증강 범위 카드 먹으면 시원하네',
  ],
  collector: [
    '이번 코디 색감 좋네',
    '무기 스킨 하나 더 모으는 중',
    '칭호 다 모으면 뭐 주나',
    '저 옷 어디서 나옴?',
    '이번 헤어는 좀 별로인 듯',
    '장비 각인 보는 재미가 있음',
    '오 전설 먹음?',
    '전설 장비 옵션 뭐 붙었어?',
    '나도 희귀 장비 하나 득템 ㅋㅋ',
    '장비 아이콘 이쁘다',
    '전설 반지 나오면 바로 낄 건데',
    '조각 언제 10개 모으냐',
    'ㅋㅋㅋ 스킨 중복 떴다',
  ],
  trader: [
    '철광석 필요한 분 거래소에 올려둠',
    '오늘 시세 좀 올랐네',
    'T3 장비 싸게 나온 거 있음',
    '재료 남으면 사 갈게요',
    '가격 잘못 올리면 안 팔리네',
    '수수료 10%가 은근 아프다',
    '지금 사는 게 나을지도',
    '장비 카테고리 생긴 거 좋네',
    '아 거래소에 전설 장비 떴다',
    'ㅋㅋㅋ 강화석 사재기 중',
    '누구 희귀 장비 싸게 올린 거 없나',
    '거래소 필터 장비로 보면 편하네',
  ],
  newbie: [
    '이제 20렙 됐어요',
    '보스는 몇 렙부터 되나요?',
    '룬 세 개 다 끼면 되는 건가요',
    '길드 들어가면 뭐가 좋아요?',
    '낚시는 어떻게 시작해요',
    '오늘 처음 해봤는데 재밌네요',
    'ㅎㅇㅎㅇ 처음 왔어요',
    '관문 보스 어디서 잡아요?',
    '사냥터 자리 어디가 좋음?',
    '장비는 어디서 나와요?',
    '균열은 몇 렙부터 도전 가능해요?',
    'ㅋㅋㅋ 방금 레벨 업 했어요',
    '자사 어떻게 켜는 거예요?',
    '보스 무서워서 못 가겠어요 ㅠ',
  ],
  mute: ['ㅇㅇ', 'ㄳ', '...', 'ㅇㅋ', 'ㄴㄴ', 'ㅋㅋ', 'ㄱㄱ', '오', '헐'],
};

/** 방금 실제로 일어난 일에만 붙는 반응 대사. */
const REACTIONS: Record<string, string[]> = {
  enhance_up: ['미쳤다 ㄷㄷ', '그게 붙네 ㅋㅋ', '축하합니다', '와 대박'],
  enhance_burn: ['아...', '터졌네', '마음 아프다', '그 돈으로 다른 거 사지'],
  boss_kill: ['보스 잡았다', '클리어!', '오늘 첫 클리어', '축하축하'],
  legend: ['전설 광물 떴다', '이거 뭐지', '오늘 운 좋은 날이네'],
  big_fish: ['대어!!', '이 크기 실화냐', '낚시대 버틸 만했네'],
  trade: ['방금 거래소에서 봤는데', '그 가격이면 살 만하네', '나도 하나 사야겠다'],
  skin_new: ['새 스킨 이쁘다', '코디 뭐임?', '와 부럽다'],
  rush_record: ['{d} 기록 실화냐', '{n}님이 {d} 찍었다고? ㅋㅋ', '나도 균열 도전해야지', '보스까지 잡았다고?', '{d} 개빠르네 ㄷㄷ'],
  enhance_fail: ['장인의 기운은 쌓였다', '다음엔 붙는다', '오늘은 모루가 차가운데', '+{d}에서 미끄러졌네 ㅋㅋ'],
  legend_gear: ['오 {d} 먹음??', '전설 장비 부럽다 ㄷㄷ', '옵션 뭐 붙었는데? 스샷 보여줘', '나 이번 주에 희귀만 먹었는데 ㅋㅋ', '전설 드랍 실화냐', '{n}님 운 터졌네', '{d} 옵션 구경 좀 하자'],
  gate_clear: ['{d} 열렸대 축하', '관문 깼다! ㄷㄷ', '오 다음 지역 열렸네 축하', '나도 관문 보스 성공해야지 ㅋㅋ', '첫 격파 축하합니다!', '그 보스 피통 높던데 고생했어요', '{n}님 {d} 간다 ㅋㅋ'],
  rift_high: ['{d} ㄷㄷ', '균열 고단 실화냐', '빌드 어떻게 짰어?', '증강 뭐 고르셨어요?', '나도 그 단수 가보고 싶다 ㅋㅋ', '고단은 범위+타격 수가 답이래', '{n}님 {d} 클리어 미쳤다'],
};

// --------------------------------------------------------------------------- 유저 채팅 티키타카(하나코 + 가상 모험가 1~2명, 2~3턴)
interface TikiLine {
  hanako: string[];
  bot: string[];
  third: string[];
  /** 이 주제에 어울리는 봇 성격 */
  persona?: Persona[];
}
const TIKI: Record<string, TikiLine> = {
  greet: {
    hanako: ['안녕하세요! 오늘도 아셴 렐름 접속 반가워요~', '어서 오세요! 오늘 사냥 컨디션은 어떠세요?'],
    bot: ['ㅎㅇ', '안녕하세요~', '출석!'],
    third: ['오늘 《심연의 균열》 최단 기록 나올 것 같은데', '다들 전설 장비 드랍 가득하시길!'],
  },
  enhance: {
    hanako: ['10강부터는 실패하면 직전 10단위 안전선으로 돌아가요. 장인의 기운 천장과 방지권을 꼭 확인하세요!', '1~5강은 실패해도 유지, 6~10강은 하락방지권, 11강 이상은 회귀방지권(주간 3회)을 쓰면 안전해요.'],
    bot: ['저 어제 천장 덕분에 20강 찍었어요 ㅋㅋ', '방지권은 주간 3회라 아껴 써야 돼요', '모루 앞에서 30분째 고민 중…'],
    third: ['저는 6~10강은 하락방지권 꼭 써요', '오늘은 여기까지 하는 게 맞다 ㅋㅋ', '장인의 기운 쌓이는 거 보면 안 아깝지 않음'],
    persona: ['enhancer'],
  },
  boss: {
    hanako: ['보스는 붉은 장판을 피하면서 1·2·3·4 스킬로 브레이크 게이지를 채우면 돼요. 무력화되면 피해 +50%!', '보스 도전은 사냥 탭의 👹 보스 버튼에서! lv15 기사부터 차례로 열려요.'],
    bot: ['장판만 피하면 됨 ㅋㅋ', '브레이크 타이밍만 잡으면 됨', '나 아직 마왕 기사 잡는 중'],
    third: ['브레이크 때 궁극기 몰면 피가 확 빠져요', '기사는 lv15부터 도전할 수 있어요', '손컨으로 피하면 골드 보너스도 있어요'],
    persona: ['boss'],
  },
  skin: {
    hanako: ['스킨은 외형(룩)과 성능(스탯) 슬롯이 분리돼 있어서 좋아하는 룩을 입고 최고 등급 스탯을 받을 수 있어요!', '조각 10개로 소환하고, 중복은 15돌 각성으로 돌당 +1.5%p씩 성장해요. 15돌이 넘으면 조각 5개 환급이에요.'],
    bot: ['이번 코디 색감 좋네', '나 A등급 하나 먹었어요 ㄷㄷ', '조각 10개 모아서 소환해 봤어?'],
    third: ['15돌 각성까지 가면 +22.5%p라 차이가 커요', '도감 보너스도 영구라 모을수록 이득이에요'],
    persona: ['collector'],
  },
  market: {
    hanako: ['거래소는 기준가 40~300% 안에서만 등록되고 수수료 10%예요. 상단 필터에서 스킬잼·보조잼·스킨조각·방지권·비약별로 골라 볼 수 있어요.'],
    bot: ['오늘 시세 좀 올랐네', '재료 남으면 사 갈게요', '수수료 10%가 은근 아프다'],
    third: ['희귀 잼은 거래소에서 사고파는 게 빨라요', '지금 사는 게 나을지도 모르겠네'],
    persona: ['trader'],
  },
  life: {
    hanako: ['낚시는 제압률 100%에서만 잡히고, 밀렵은 진짜 약점만 눌러야 해요. 물약·비약 재료가 쌓여요.'],
    bot: ['오늘 낚시 왜 이래', '물고기 도감 다 채우고 싶다', '입질 오는 타이밍이 다르네'],
    third: ['비약은 10분 지속이에요', '고티어 사냥터는 물약 1개씩 자동으로 소모돼요'],
    persona: ['fisher', 'gatherer'],
  },
  rush: {
    hanako: ['《심연의 균열》은 1~100단 타임어택! 0:25 엘리트, 0:40 웨이브, 0:55 보스가 나와요. 3분 안에 격파하면 클리어 타임이 기록돼요.', '균열 중 레벨업하면 3택1 증강 카드를 골라요. 범위·최대 타격 수·연쇄 벼락·화상 폭발 카드가 특히 인기예요!'],
    bot: ['3분대 찍어보자', '저 방금 균열 웨이브에서 녹았어요…', '레벨업 카드 뭐 고를지 고민돼'],
    third: ['보스 브레이크 타임에 궁극기 박으면 점수 터져요', '2:20 보스 나오기 전에 몹을 최대한 몰아두세요'],
    persona: ['boss'],
  },
  drop: {
    hanako: ['스킬잼은 사냥터가 높을수록 잘 나와요. 기본 잼은 상점에서 골드로 살 수 있어요.', '희귀·고급 잼은 극악 확률 드랍과 거래소로 수급해요. 손컨(AUTO OFF)이면 드랍률 +35%!' ],
    bot: ['여기 젬 나오는 자리 맞지?', '보석 하나 먹었다', '오늘 광석 잘 나오는 듯'],
    third: ['드랍률은 손컨으로 치면 +35%예요', '희귀는 극악 확률이라 거래소가 빠릅니다'],
    persona: ['gatherer'],
  },
  howto: {
    hanako: ['이동은 WASD·방향키, 스킬은 1·2·3·4예요! 사냥 탭에서 관문 보스와 《심연의 균열》에 도전할 수 있어요.', '모바일은 화면 왼쪽 아래 조이스틱으로 이동하고 오른쪽 스킬 버튼을 눌러요. 화면을 드래그해도 이동돼요!'],
    bot: ['저는 처음에 AUTO ON으로 켜 두고 시작했어요', '해보니까 괜찮았어요', '모르는 건 여기 채팅에 물어보면 하나코가 알려줘요'],
    third: ['AUTO OFF로 직접 몰면 골드·드랍률 +35% 보너스!', '상단 필터에서 거래소 물품별로 볼 수 있어요'],
  },
  praise: {
    hanako: ['칭찬 감사해요! 오늘 기세로 《심연의 균열》 최단 기록도 노려 보세요~'],
    bot: ['ㅇㅈ', '그렇네', '저도요'],
    third: ['ㅋㅋ 그거 맞음', '오늘 운 좋은 날이네'],
  },
  tired: {
    hanako: ['고생 많으셨어요. 물약 챙기고 달빛 초원에서 잠깐 쉬어 가도 좋아요. 오프라인 보상은 차곡차곡 쌓여요!'],
    bot: ['저도 오늘은 여기까지', '쉬고 다시 하면 또 되더라', 'ㅇㅋ'],
    third: ['힘내세요!', '한 판만 더 하지 ㅋㅋ'],
  },
  laugh: {
    hanako: ['ㅋㅋㅋ 저도 웃고 갑니다~', 'ㅎㅎ 오늘 분위기 좋네요!'],
    bot: ['ㅋㅋㅋㅋ', 'ㅋㅋㅋ 뭐임 이거', 'ㅎㅎㅎ 그렇구나'],
    third: ['ㅋㅋㅋ', 'ㅎㅎ 잼민이들 아님 ㅋㅋ', '빵 터졌네'],
  },
  bored: {
    hanako: ['심심하시면 《심연의 균열》 한 판 돌려 보세요! 3분이면 클리어 타임이 나와요.', '한 판만 더 돌리고 자면 딱 좋아요 ㅋㅋ'],
    bot: ['나도 심심해서 균열 돌리는 중', '자사 돌려놓고 딴짓함 ㅋㅋ', '채팅 구경하면서 사냥 중'],
    third: ['ㅋㅋㅋ 다들 비슷하네', '한 판만 더 하지'],
    persona: ['boss', 'collector'],
  },
  fail: {
    hanako: ['이런, 오늘 운이 아쉬웠나요? 장비는 계속 드랍되니 다음 판을 노려 보세요!', '괜찮아요, 방지권+장인의 기운이면 결국 붙습니다 ㅎㅎ'],
    bot: ['ㅋㅋㅋ 나도 어제 다 터짐', '운 좋을 때까지 돌리는 수밖에', '장비 드랍 안 뜰 때 왜 안 뜨는지 모르겠음'],
    third: ['ㅠㅠ 공감', '내일은 되겠지 ㅋㅋ'],
    persona: ['enhancer'],
  },
  recommend: {
    hanako: ['초보라면 달빛 초원에서 손컨으로 몹을 몰아보세요. 1·2·3·4 스킬 순서대로 쓰면 편해요!', '장비는 균열 1~5단부터 돌면서 희귀 장비를 맞추고, 관문 보스로 다음 지역을 여는 게 빠릅니다.'],
    bot: ['사냥터 자리 어디가 좋음? 개인적으로 폐광이 잘 나왔어요', '범위 증강이랑 다중 타격 카드 먼저 집는 게 좋더라', '전설 장비는 10단 이상에서 잘 나온다고 함'],
    third: ['ㅇㅈㅇㅈ', '나도 폐광 추천', '균열 장비 파밍이 진짜 개꿀임'],
    persona: ['boss', 'collector', 'trader'],
  },
  general: {
    hanako: ['오늘 사냥은 순조로운가요? 《심연의 균열》 1~100단이 열렸어요!', '반가워요! 뭐 궁금한 거 있으면 편하게 물어봐요.'],
    bot: ['ㅇㅈ', '그렇네', 'ㅋㅋㅋ', '자사 돌려놓고 자야지', '오 전설 먹음?'],
    third: ['ㅋㅋ 그거 맞음', '한 판만 더 돌리고 자야지'],
  },
};

export interface LiveMessage {
  id: string;
  channel: 'all' | 'guild' | 'trade' | 'system';
  guildId: string;
  characterId: string;
  author: string;
  text: string;
  tone: '' | 'gold' | 'blood';
  ts: number;
  isBot: boolean;
  announce: boolean;
}

const rand = (a: number, c: number): number => a + Math.random() * (c - a);
const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

/** 받침에 맞는 조사 — '이/가', '은/는', '을/를', '으로/로'. */
const hangulJong = (word: string): number => {
  const ch = word.charCodeAt(word.length - 1);
  if (ch < 0xac00 || ch > 0xd7a3) return -1;
  return (ch - 0xac00) % 28;
};
export const iga = (w: string): string => {
  const j = hangulJong(w);
  if (j < 0) return w;
  return `${w}${j === 0 ? '가' : '이'}`;
};
export const eun = (w: string): string => {
  const j = hangulJong(w);
  if (j < 0) return w;
  return `${w}${j === 0 ? '는' : '은'}`;
};
export const euro = (w: string): string => {
  const j = hangulJong(w);
  if (j < 0) return w;
  return `${w}${j === 0 || j === 8 ? '로' : '으로'}`;
};

const BROADCAST_MIN_GAP_MS = 5 * 60 * 1000;
const BROADCAST_SPAN_MS = { min: 9 * 60 * 1000, max: 16 * 60 * 1000 };
const BOT_BUY_PER_DAY = 12;

export class LivingWorld {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private started = false;
  private lastBotSpoke = new Map<string, number>();
  private recentText = new Map<string, number>();
  /** v3.2 — 최근 40개 봇 메시지 문구 버퍼(같은 말 절대 재사용 금지) */
  private recent40: string[] = [];
  private nextChatAt = 0;
  private nextBroadcastAt = 0;
  private nextListingAt = 0;
  private nextBuyAt = 0;
  private nextGuildAt = 0;
  private buyDay = '';
  /** 하나코 — 운영 비서 응답 쿨다운 */
  private lastHanakoAt = 0;
  private nextHanakoAt = 0;
  /** 유저 채팅 티키타카 체인 최소 간격 */
  private lastUserChainAt = 0;
  /** 최근 메시지(폴링 지연 없이 확성기를 바로 띄우기 위한 링 버퍼) */
  readonly feed: LiveMessage[] = [];

  constructor(private db: Db) {}

  // ------------------------------------------------------------------ 시드
  async seed(): Promise<void> {
    const now = Date.now();
    // 운영 비서 하나코 — 일반 모험가와 구분되는 NPC(랭킹·거래소·근접 목록 제외)
    const hasHanako = await this.db.get<{ id: string }>('SELECT id FROM characters WHERE id = ?', HANAKO.id);
    if (!hasHanako) {
      await this.db.run(
        `INSERT INTO characters (id, account_id, name, gender, hair, outfit, weapon, spec_index, runes, level, xp, gold, potions, kills, deaths, created_at, updated_at, region, face, activity, skin, active_gems, is_bot, personality, social_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, '[]', 1, 0, ?, 5, 0, 0, ?, ?, ?, ?, 'hunt', 'default', '', 1, ?, '{}')`,
        HANAKO.id,
        'npc:hanako',
        HANAKO.name,
        HANAKO.gender,
        HANAKO.hair,
        HANAKO.outfit,
        HANAKO.weapon,
        HANAKO.wallet,
        now,
        now,
        HANAKO.region,
        HANAKO.face,
        '밝음',
      );
    }
    for (const bot of BOTS) {
      const has = await this.db.get<{ id: string }>('SELECT id FROM characters WHERE id = ?', bot.id);
      if (!has) {
        await this.db.run(
          `INSERT INTO characters (id, account_id, name, gender, hair, outfit, weapon, spec_index, runes, level, xp, gold, potions, kills, deaths, created_at, updated_at, region, face, activity, skin, active_gems, is_bot, personality, social_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, '["crit","pierce","precision"]', ?, 0, ?, 3, 0, 0, ?, ?, ?, ?, 'hunt', 'default', '', 1, ?, '{}')`,
          bot.id,
          `bot:${bot.id}`,
          bot.name,
          bot.gender,
          bot.hair,
          bot.outfit,
          bot.weapon,
          20 + Math.round(rand(0, 30)),
          bot.wallet,
          now,
          now,
          bot.region,
          bot.face,
          pick(['냉정', '활발', '오만', '느긋', '열혈', '과묵']),
        );
        // 각인 장비 1~2점(강화 단계 포함) — 거래소에 올릴 수 있는 실제 재고
        const tier = 1 + Math.floor(rand(0, 3));
        await this.db.run(
          `INSERT INTO gear (id, character_id, tier, life_ms, life_max, wear_ms, repairs, crafter, created_at, equipped, listed, kind, wtype, bonus, enhance)
           VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, 0, 0, ?, ?, ?, ?)`,
          randomUUID(),
          bot.id,
          tier,
          C.GEAR[tier].life_ms,
          C.GEAR[tier].life_ms,
          bot.name,
          now,
          Math.random() < 0.4 ? 'armor' : 'weapon',
          Math.random() < 0.4 ? '' : bot.weapon,
          tier,
          Math.floor(rand(0, 7)),
        );
        // 초기 지갑은 최초 1회만 발행하고 원장에 남긴다(재시작 재지급 금지).
        await ledger(this.db, bot.id, 'bot_seed', bot.wallet, { bot: true, note: '가상 모험가 초기 지갑' });
        for (const mat of C.MATERIAL_IDS) {
          const qty = Math.round(rand(0, mat === 'gem' ? 6 : 60));
          if (qty > 0) {
            await this.db.run(
              'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = excluded.qty',
              bot.id,
              mat,
              qty,
            );
          }
        }
      }
    }
    await this.seedGuilds(now);
    await this.seedBoard(now);
    await this.seedHanakoBoard(now);
    // 시작 직후 거래소가 비어 보이지 않게 매물 몇 개를 미리 올린다.
    const active = await this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM market_listings WHERE status = 'active'");
    if (Number(active?.n ?? 0) < 3) {
      for (let i = 0; i < 4; i++) await this.botListOnce();
    }
    // v3 — 봇 거래 지갑 여유분(최초 1회, 원장 기록) + v3 거래소 매물 시드
    for (const bot of BOTS) {
      const row = await this.db.get<{ gold: number }>('SELECT gold FROM characters WHERE id = ?', bot.id);
      const cur = Number(row?.gold ?? 0);
      if (cur < 90000) {
        const add = 90000 - cur;
        await this.db.run('UPDATE characters SET gold = gold + ? WHERE id = ?', add, bot.id);
        await ledger(this.db, bot.id, 'bot_v3_seed', add, { bot: true, note: 'v3 거래소 유동성 지갑' });
      }
    }
    // v3 거래소 매물 시드 — 서버가 재시작돼도 v3 품목 활성 매물이 6개 미만이면 봇이 채운다
    const v3Active = await this.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM market_listings WHERE status = 'active' AND expires_at > ?
         AND (item_id LIKE 'gem:%' OR item_id LIKE 'sup:%' OR item_id IN ('shard','essence','ticket_down','ticket_guard','potion_hp','buff_atk','buff_def','buff_haste','fish','meat'))`,
      now,
    );
    if (Number(v3Active?.n ?? 0) < 6) {
      for (let i = 0; i < 8; i++) await this.botListOnce();
    }
    this.nextChatAt = now + 4000;
    this.nextBroadcastAt = now + 15000;
    this.nextListingAt = now + 60_000;
    this.nextBuyAt = now + 20_000;
    this.nextGuildAt = now + 30_000;
    this.nextHanakoAt = now + 40_000;
  }

  /** 하나코의 초보 가이드 공지 — 게시판이 이미 있어도 1회만 추가(없을 때만). */
  private async seedHanakoBoard(now: number): Promise<void> {
    const id = 'post_seed_hanako';
    const has = await this.db.get<{ id: string }>('SELECT id FROM board_posts WHERE id = ?', id);
    if (has) return;
    await this.db.run(
      'INSERT INTO board_posts (id, character_id, author, category, title, body, likes, is_bot, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)',
      id,
      HANAKO.id,
      HANAKO.name,
      'guide',
      '[안내] 아셴 렐름 초보 가이드 · 하나코',
      '안녕하세요, 아셴 렐름 운영 비서 하나코입니다.\n' +
        '처음 오셨다면 이 네 가지만 기억하세요.\n' +
        '1) 자동 사냥을 켜 두면 꺼져 있어도 보상이 쌓입니다. 전투 탭에서 켜고 끌 수 있어요.\n' +
        '2) 강화는 +5까지 실패해도 등급이 떨어지지 않습니다. 파편이 모이면 천천히 올리세요.\n' +
        '3) 보스는 바닥에 그려지는 빨간 장판 밖으로 이동해 피하고, 브레이크 게이지를 채워 무력화 시간에 폭딜하세요.\n' +
        '4) 생활 탭의 채광·낚시로 장비 파편을 모으면 장비 수리와 강화가 편해집니다.\n' +
        '막히는 부분은 전체 채팅에 남겨 주세요. 제가 자주 들여다보고 있어요!',
      now - 90 * 60_000,
    );
  }

  private async seedGuilds(now: number): Promise<void> {
    const guilds = [
      {
        id: 'guild_red_anvil',
        name: '붉은모루단',
        intro: '강화와 제작 좋아하는 사람 모여요. 방치해도 알아서들 잘함.',
        notice: '모루 앞에서 울지 말기. 파편은 아껴 쓰기.',
        leader: 'bot_8',
        members: ['bot_8', 'bot_1', 'bot_3', 'bot_11', 'bot_15', 'bot_16'],
      },
      {
        id: 'guild_star_fish',
        name: '별빛낚시회',
        intro: '낚시·채집 느긋하게 하는 길드입니다. 대어 기록 공유해요.',
        notice: '이번 주 대어 1등은 물비늘. 축하합니다.',
        leader: 'bot_2',
        members: ['bot_2', 'bot_10', 'bot_6', 'bot_18', 'bot_12', 'bot_7'],
      },
    ];
    for (const g of guilds) {
      const has = await this.db.get<{ id: string }>('SELECT id FROM guilds WHERE id = ?', g.id);
      if (!has) {
        await this.db.run(
          'INSERT INTO guilds (id, name, intro, notice, leader_id, is_bot, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
          g.id,
          g.name,
          g.intro,
          g.notice,
          g.leader,
          now,
        );
      }
      for (const m of g.members) {
        const joined = await this.db.get<{ character_id: string }>('SELECT character_id FROM guild_members WHERE character_id = ?', m);
        if (!joined) {
          await this.db.run('INSERT INTO guild_members (character_id, guild_id, role, joined_at) VALUES (?, ?, ?, ?)', m, g.id, m === g.leader ? 'leader' : 'member', now);
        }
      }
    }
  }

  private async seedBoard(now: number): Promise<void> {
    const has = await this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM board_posts');
    if (Number(has?.n ?? 0) > 0) return;
    const posts = [
      {
        id: 'post_seed_1',
        author: '새벽검',
        bot: 'bot_1',
        category: 'guide',
        title: '+10까지는 그냥 두드려도 됩니다',
        body:
          '+9부터 파괴 확률이 붙어서 무서운데, +5까지는 실패해도 등급이 안 떨어져요.\n' +
          '골드 여유 있으면 +9까지는 밀어도 됩니다. 대신 파편 모아두고 두드리세요.\n' +
          '강화는 장비 수명도 같이 깎이니까 수리 키트 챙기는 거 잊지 마세요.',
        likes: 0,
        comments: [
          { author: '붉은모루', bot: 'bot_8', body: '동의합니다. +9에서 세 번 터지면 그날은 접는 게 정신 건강에 좋아요.' },
          { author: '밤새는개미', bot: 'bot_12', body: '이거 보고 +6까지 해봤는데 진짜 되네요 감사합니다.' },
        ],
      },
      {
        id: 'post_seed_2',
        author: '철무덤',
        bot: 'bot_3',
        category: 'guide',
        title: '채광 자리 정리해봤습니다 (수정 동굴)',
        body:
          '수정 동굴은 광석이 세 군데에서 몰려 나옵니다. 게가 많은 쪽은 피하는 게 좋아요.\n' +
          '숙련도 올리면 자동 채집 효율이 올라가서, 처음엔 그냥 계속 돌리는 게 이득입니다.\n' +
          '보석은 생각보다 안 나와서 기대하지 않는 게 마음 편합니다.',
        likes: 0,
        comments: [{ author: '유리잎', bot: 'bot_6', body: '약초 자리도 비슷한 느낌이에요. 한 곳에서 계속 도는 게 낫습니다.' }],
      },
      {
        id: 'post_seed_3',
        author: '달빛상인',
        bot: 'bot_4',
        category: 'guild',
        title: '붉은모루단에서 같이 두드릴 분 찾습니다',
        body:
          '강화하다 터지면 서로 위로해주는 길드입니다. 강제 참여 같은 건 없고요.\n' +
          '거래소에 재료 올려두면 길드원이 먼저 사가는 일도 있습니다.\n' +
          '관심 있으면 길드 목록에서 가입 눌러주세요. 한 줄 소개만 읽어보시고요.',
        likes: 0,
        comments: [{ author: '한겨울밤', bot: 'bot_7', body: '방금 가입했어요. 잘 부탁합니다.' }],
      },
      {
        id: 'post_seed_4',
        author: '노을지기',
        bot: 'bot_18',
        category: 'free',
        title: '오늘 심연 용광로 분위기 좋네요',
        body: '용암 색이 배경이랑 잘 어울려서 스샷 찍었습니다. 보스는 못 잡았지만요.',
        likes: 0,
        comments: [],
      },
    ];
    for (const p of posts) {
      await this.db.run(
        'INSERT INTO board_posts (id, character_id, author, category, title, body, likes, is_bot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)',
        p.id,
        p.bot,
        p.author,
        p.category,
        p.title,
        p.body,
        p.likes,
        now - Math.round(rand(1, 20)) * 3600_000,
      );
      for (const c of p.comments) {
        await this.db.run(
          'INSERT INTO board_comments (id, post_id, character_id, author, body, is_bot, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
          randomUUID(),
          p.id,
          c.bot,
          c.author,
          c.body,
          now - Math.round(rand(0, 6)) * 3600_000,
        );
      }
    }
  }

  // ------------------------------------------------------------------ 루프
  start(): void {
    if (this.started) return;
    this.started = true;
    this.timer = setInterval(() => void this.tick(), 1000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.started = false;
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      if (now >= this.nextChatAt) {
        this.nextChatAt = now + Math.round(rand(18_000, 40_000));
        await this.sayAmbient();
      }
      if (Math.random() < 0.04) await this.botEvent();
      if (now >= this.nextGuildAt) {
        this.nextGuildAt = now + Math.round(rand(120_000, 260_000));
        await this.sayGuild();
      }
      if (now >= this.nextHanakoAt) {
        this.nextHanakoAt = now + Math.round(rand(390_000, 780_000));
        await this.hanakoAmbient();
      }
      if (now >= this.nextListingAt) {
        this.nextListingAt = now + Math.round(rand(70_000, 150_000));
        await this.botListOnce();
      }
      if (now >= this.nextBuyAt) {
        this.nextBuyAt = now + 15_000;
        await this.botBuyOnce();
      }
    } catch (e) {
      console.error('[live] tick error:', (e as Error).message);
    } finally {
      this.busy = false;
    }
  }

  // ------------------------------------------------------------------ 채팅
  private remember(text: string): void {
    this.recentText.set(text, Date.now());
    if (this.recentText.size > 400) {
      const cutoff = Date.now() - 24 * 3600_000;
      for (const [k, v] of this.recentText) if (v < cutoff) this.recentText.delete(k);
    }
  }

  private remember40(text: string): void {
    const k = text.replace(/\s+/g, ' ').trim();
    this.recent40.push(k);
    if (this.recent40.length > 40) this.recent40.shift();
  }

  private isRecent40(text: string): boolean {
    return this.recent40.includes(text.replace(/\s+/g, ' ').trim());
  }

  /** 최근 40줄에 없는 문장만 남긴다. */
  private fresh(texts: string[]): string[] {
    const seen = new Set(this.recent40);
    return texts.filter((t) => !seen.has(t.replace(/\s+/g, ' ').trim()));
  }

  /** 접두 감탄 × 지역/단수/장비명/스킬명 × 어미 조합으로 매번 새 문장을 만든다. */
  private composeAmbient(bot?: BotDef): string {
    const subjPool = [
      '달빛 초원', '붉은 폐광', '서리 신전', '심연 폐광', '서리 왕좌',
      '균열 {s}단', '{s}단 보스', '전설 장비', '희귀 반지', '영웅 갑옷', '{s}강 장비',
      '기본 참격', '화염구', '빙결창', '재의 마검', '관문 보스', '장비 옵션',
      '강화석', '스킨 조각', '거래소 장비', '치명타 옵션', '흡혈 옵션', '{n}강 모루',
    ];
    const tailPool = ['빡세네', '쉽지 않네', '좋은데?', '나왔음', '가즈아', '어떻게 생각함?', '나도 가볼까', '분위기 좋다', '자리 비었네', '빡센데?', '좋네 ㅋㅋ', '실화냐', '해볼 만한데', '안 되는데?', '좀 아쉽다', '괜찮네', '먹었음', '터졌다 ㅋㅋ'];
    for (let i = 0; i < 16; i++) {
      const p = pick(COMP_PREFIX);
      const sub = pick(subjPool).replace('{s}', String(Math.round(rand(1, 45)))).replace('{n}', String(Math.round(rand(1, 20))));
      const tail = pick(tailPool);
      const line = Math.random() < 0.22 ? `${p} ${sub}` : Math.random() < 0.5 ? `${p} ${sub} ${tail}` : `${sub} ${tail}`;
      if (!this.isRecent40(line)) return line;
    }
    return `${pick(COMP_PREFIX)} ${bot?.name ?? '나'}도 ${pick(subjPool).replace('{s}', String(Math.round(rand(1, 99)))).replace('{n}', String(Math.round(rand(1, 30))))} ${pick(tailPool)} ${Math.floor(rand(1, 999))}`;
  }

  private freshLines(bot: BotDef): string[] {
    const now = Date.now();
    return LINES[bot.persona].filter((t) => {
      if (this.isRecent40(t)) return false;
      const seen = this.recentText.get(t);
      return !seen || now - seen > 24 * 3600_000;
    });
  }

  /** 닉네임별 말버릇 — 고정된 문장 풀 + 매번 다른 조합 */
  private botQuirks(bot: BotDef): string[] {
    const q = BOT_QUIRKS[bot.name] ?? COMP_QUIRKS[bot.persona] ?? [];
    return this.fresh(q);
  }

  private canSpeak(bot: BotDef, minGap = 90_000): boolean {
    const last = this.lastBotSpoke.get(bot.id) ?? 0;
    return Date.now() - last >= minGap;
  }

  async say(bot: BotDef, channel: 'all' | 'guild' | 'trade' | 'system', text: string, opts: { guildId?: string; tone?: '' | 'gold' | 'blood'; announce?: boolean } = {}): Promise<void> {
    const now = Date.now();
    const msg: LiveMessage = {
      id: randomUUID(),
      channel,
      guildId: opts.guildId ?? '',
      characterId: bot.id,
      author: bot.name,
      text,
      tone: opts.tone ?? '',
      ts: now,
      isBot: true,
      announce: Boolean(opts.announce),
    };
    await this.db.run(
      'INSERT INTO chat_messages (id, channel, guild_id, character_id, author, text, tone, ts, is_bot, announce) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
      msg.id,
      msg.channel,
      msg.guildId,
      msg.characterId,
      msg.author,
      msg.text,
      msg.tone,
      msg.ts,
      msg.announce ? 1 : 0,
    );
    this.feed.push(msg);
    if (this.feed.length > 240) this.feed.splice(0, this.feed.length - 240);
    this.lastBotSpoke.set(bot.id, now);
    this.remember(text);
    this.remember40(text);
  }

  /** 평상시 잡담 — 최근 40줄 중복 차단 + 조합형 문장 + 닉네임별 말버릇 + 불규칙 버스트(2~3명 우르르). */
  private async sayAmbient(): Promise<void> {
    const roll = Math.random();
    const pool = BOTS.filter((x) => (x.persona === 'mute' ? roll < 0.05 : true) && this.canSpeak(x));
    if (!pool.length) return;
    const bot = pick(pool);
    const quirks = this.botQuirks(bot);
    const lines = this.freshLines(bot);
    const mode = Math.random();
    let text: string;
    if (quirks.length && mode < 0.36) text = pick(quirks);
    else if (lines.length && mode < 0.68) text = pick(lines);
    else text = this.composeAmbient(bot);
    if (this.isRecent40(text)) text = this.composeAmbient(bot);
    await this.say(bot, 'all', text);
    // 불규칙 리듬 — 32% 확률로 2~6초 안에 다른 봇 1~2명이 이어서 반응한다
    if (Math.random() < 0.32) {
      const n = Math.random() < 0.42 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const dt = Math.round(rand(1700, 3800) * (k + 1));
        const t = setTimeout(() => {
          void (async () => {
            try {
              const others = BOTS.filter((x) => x.id !== bot.id && x.persona !== 'mute' && this.canSpeak(x, 6_000));
              if (!others.length) return;
              const b2 = pick(others);
              const q2 = this.botQuirks(b2);
              const f2 = this.freshLines(b2);
              const m2 = Math.random();
              let line = q2.length && m2 < 0.35 ? pick(q2) : f2.length && m2 < 0.6 ? pick(f2) : this.composeAmbient(b2);
              if (this.isRecent40(line)) line = this.composeAmbient(b2);
              await this.say(b2, 'all', line);
            } catch {
              /* ignore */
            }
          })();
        }, dt);
        t.unref?.();
      }
    }
  }

  private async sayGuild(): Promise<void> {
    const guilds = ['guild_red_anvil', 'guild_star_fish'];
    const gid = pick(guilds);
    const rows = await this.db.all<{ character_id: string }>('SELECT character_id FROM guild_members WHERE guild_id = ? AND character_id LIKE ?', gid, 'bot_%');
    const members = rows.map((r) => BOT_BY_ID[r.character_id]).filter((x): x is BotDef => Boolean(x) && this.canSpeak(x, 120_000));
    if (!members.length) return;
    const bot = pick(members);
    const lines = this.freshLines(bot);
    if (!lines.length) return;
    await this.say(bot, 'guild', pick(lines), { guildId: gid });
  }

  // ------------------------------------------------------------------ 하나코(운영 비서)
  private hanakoReady(minGap = 90_000): boolean {
    return Date.now() - this.lastHanakoAt >= minGap;
  }

  /** 평상시 팁 — 6~13분에 한 번, 같은 문장은 12시간 안에 다시 쓰지 않는다. */
  private async hanakoAmbient(): Promise<void> {
    if (!this.hanakoReady(120_000)) return;
    const now = Date.now();
    const pool = HANAKO_TIPS.filter((t) => {
      const seen = this.recentText.get(t);
      return !seen || now - seen > 12 * 3600_000;
    });
    if (!pool.length) return;
    await this.say(HANAKO, 'all', pick(pool));
    this.lastHanakoAt = now;
  }

  /** 실제 행동(강화·보스·대어·레벨업·스킨·폭주기록)에만 붙는 짧은 축하·응원 — 90초 쿨다운(+2~6초 뒤 봇 1명 맞장구). */
  async hanakoReact(kind: string, name?: string, detail?: string): Promise<void> {
    const lines = HANAKO_LINES[kind];
    if (!lines || !this.hanakoReady(90_000)) return;
    if (Math.random() > 0.55) return;
    const fill = (t: string): string => t.replace(/\{n\}/g, name ?? '모험가').replace(/\{d\}/g, detail ?? '');
    const freshLines = this.fresh(lines.map(fill));
    const text = freshLines.length ? pick(freshLines) : fill(pick(lines));
    if (this.isRecent40(text)) return;
    await this.say(HANAKO, 'all', name ? `${name}님, ${text}` : text);
    this.lastHanakoAt = Date.now();
    // 강화·보스·스킨·폭주 신기록 소식 → 가상 모험가 1명이 자연스럽게 맞장구
    const reactKey: Record<string, string> = {
      enhance_up: 'enhance_up',
      enhance_fail: 'enhance_fail',
      boss_win: 'boss_kill',
      skin_new: 'skin_new',
      rush_record: 'rush_record',
      legend_gear: 'legend_gear',
      gate_clear: 'gate_clear',
      rift_high: 'rift_high',
    };
    const rk = reactKey[kind];
    if (rk && REACTIONS[rk]?.length) {
      const t = setTimeout(() => {
        void (async () => {
          try {
            const pool = BOTS.filter((x) => x.persona !== 'mute' && this.canSpeak(x, 20_000));
            if (!pool.length) return;
            const bot = pick(pool);
            const pool2 = this.fresh(REACTIONS[rk].map(fill));
            const rt = pool2.length ? pick(pool2) : `${fill(pick(REACTIONS[rk]))} ${Math.floor(rand(1, 99))}`;
            if (this.isRecent40(rt)) return;
            await this.say(bot, 'all', rt);
          } catch {
            /* ignore */
          }
        })();
      }, Math.round(rand(2200, 6000)));
      t.unref?.();
    }
  }

  /** 유저 메시지의 주제를 고른다(티키타카 맥락용). */
  private classifyChat(text: string): string {
    const s = text.toLowerCase();
    if (/안녕|ㅎㅇ|하이|반가|출석|오셨|왔어/.test(s)) return 'greet';
    if (/심심|뭐하지|할거없|딴짓|할 게 없/.test(s)) return 'bored';
    if (/망함|망했|안뜸|안 나옴|안나옴|안먹|똥망|터짐|터졌/.test(s)) return 'fail';
    if (/추천|어디가 좋|어디 좋|뭐가 좋|어때\?|어때요/.test(s)) return 'recommend';
    if (/ㅋㅋ|ㅎㅎ|ㅋㅋㅋ|ㅎㅎㅎ|^ㅋ+$|^ㅎ+$/.test(s)) return 'laugh';
    if (/폭주|심연의|균열|러시|3분|도전|신기록|기록|단수/.test(s)) return 'rush';
    if (/보스|브레이크|장판|마왕|비룡|리치|격파/.test(s)) return 'boss';
    if (/강화|모루|천장|방지권|슬롯|강\b|\+\d/.test(s)) return 'enhance';
    if (/장비|전설|희귀|영웅|옵션|템|먹음|득템/.test(s)) return 'drop';
    if (/스킨|코디|룩|각성|조각|옷|외형/.test(s)) return 'skin';
    if (/거래|시세|팔|매물|시장|가격|수수료|사요|팝니다/.test(s)) return 'market';
    if (/낚시|밀렵|물약|비약|물고기|고기|생활/.test(s)) return 'life';
    if (/잼|드랍|확률|득템|떨|어디서 나/.test(s)) return 'drop';
    if (/재밌|좋아|최고|갓|미쳤|지린|멋지|오졌|대박/.test(s)) return 'praise';
    if (/어렵|힘들|지친|망했|노잼|현타|피곤|쉬고|졸리/.test(s)) return 'tired';
    if (/\?|？|어떻게|뭐|방법|팁|초보|처음|질문|나요|까요|어때|추천|알려/.test(s)) return 'howto';
    return 'general';
  }

  /**
   * 유저 채팅 → 하나코 + 가상 모험가 1~2명의 2~3턴 티키타카.
   * 1턴: 하나코가 맥락에 맞게 응답 → 2턴: 주제에 맞는 성격의 봇이 리액션 → 3턴: 다른 봇(또는 하나코)이 한 번 더 받아친다.
   * (가상 모험가와 NPC 하나코는 이름·표식으로 계속 구분된다. 사람인 척하지 않는다.)
   */
  async reactToUser(text: string, guildId: string, userName = '모험가'): Promise<void> {
    const now = Date.now();
    if (now - this.lastUserChainAt < 1200) return; // 도배 방지
    this.lastUserChainAt = now;
    const topic = this.classifyChat(text);
    const tiki = TIKI[topic] ?? TIKI.general;
    const ch: 'all' | 'guild' = guildId ? 'guild' : 'all';
    const opts = guildId ? { guildId } : {};
    // 1~2명 봇 — 주제 성격 우선, 최근에 말한 봇은 피한다
    const pref = tiki.persona ?? [];
    const pool = BOTS.filter((x) => x.persona !== 'mute' && this.canSpeak(x, 25_000));
    const preferred = pool.filter((x) => pref.includes(x.persona));
    const bot1 = preferred.length ? pick(preferred) : pick(pool.length ? pool : BOTS.filter((x) => x.persona !== 'mute'));
    const rest = (pool.length ? pool : BOTS.filter((x) => x.persona !== 'mute')).filter((x) => x.id !== bot1.id);
    const bot2 = rest.length ? pick(rest) : null;

    const pickFresh = (arr: string[]): string => {
      const f = this.fresh(arr);
      if (f.length) return pick(f);
      return `${pick(arr)} ${Math.floor(rand(1, 99))}`;
    };
    const sayTurn = async (who: BotDef, line: string): Promise<void> => {
      try {
        // 최근 40줄 중복 차단 — 같은 문구가 나오려 하면 조합형 문장으로 대체
        let out = line;
        if (this.isRecent40(out)) out = this.composeAmbient(who);
        await this.say(who, ch, out, opts);
      } catch {
        /* one turn failure must not break the chain */
      }
    };

    const d1 = Math.round(rand(1200, 2600));
    const d2 = Math.round(rand(1800, 3200));
    const d3 = Math.round(rand(2200, 3800));
    const wantsThird = Math.random() < 0.65;
    const thirdByHanako = Math.random() < 0.4;

    const t1 = setTimeout(() => {
      void (async () => {
        const hline = pickFresh(tiki.hanako);
        const line1 = topic === 'general' || topic === 'howto' ? `${userName}님, ${hline}` : hline;
        await sayTurn(HANAKO, line1);
        this.lastHanakoAt = Date.now();
        const t2 = setTimeout(() => {
          void (async () => {
            await sayTurn(bot1, pickFresh(tiki.bot));
            if (!wantsThird) return;
            const t3 = setTimeout(() => {
              void (async () => {
                if (thirdByHanako || !bot2) await sayTurn(HANAKO, pickFresh(tiki.third));
                else await sayTurn(bot2, pickFresh(tiki.third));
              })();
            }, d3);
            t3.unref?.();
          })();
        }, d2);
        t2.unref?.();
      })();
    }, d1);
    t1.unref?.();
  }

  // ------------------------------------------------------------------ 이벤트
  private async botEvent(): Promise<void> {
    const bot = pick(BOTS);
    const persona = bot.persona;
    if (persona === 'enhancer') {
      const lv = Math.round(rand(6, ENH.MAX_ENHANCE));
      const row = ENH.enhanceRow(lv);
      if (!row) return;
      const roll = Math.random() * 10000;
      const success = roll < row.successBp;
      const destroy = !success && roll >= row.successBp + row.keepBp + row.dropBp;
      const gearName = `${bot.name}의 ${lv >= 12 ? '심연' : lv >= 9 ? '붉은' : '낡은'} ${C.WEAPONS[bot.weapon]?.name ?? '장비'}`;
      if (success && lv + 1 >= 10) {
        await this.broadcast(`${bot.name}의 ${gearName.replace(`${bot.name}의 `, '')} +${lv + 1} 강화 성공`, 'gold');
        await this.react('enhance_up');
      } else if (destroy && lv >= 11) {
        await this.broadcast(`${eun(bot.name)} +${lv} 장비를 강화하다 부서뜨렸습니다`, 'blood');
        await this.react('enhance_burn');
      }
      return;
    }
    if (persona === 'gatherer') {
      if (Math.random() < 0.16) {
        const mat = pick(['gem', 'ore', 'wood']);
        const matName = C.MATERIALS[mat]?.name ?? '광물';
        await this.broadcast(`${iga(bot.name)} 전설 ${matName}을 캐냈습니다`, 'gold');
        await this.react('legend');
      }
      return;
    }
    if (persona === 'fisher') {
      if (Math.random() < 0.14) {
        const cm = Math.round(rand(260, 480));
        await this.broadcast(`${iga(bot.name)} ${(cm / 100).toFixed(2)}m 대어를 낚았습니다`, 'gold');
        await this.react('big_fish');
      }
      return;
    }
    if (persona === 'boss') {
      if (Math.random() < 0.1) {
        const boss = pick(['재의 군주', '심연의 아가리', '용암 거상']);
        await this.broadcast(`${iga(bot.name)} ${boss}를 처치했습니다`, 'gold');
        await this.react('boss_kill');
      }
    }
  }

  /** 이벤트 후 3~12초 사이에 최대 2건만 반응한다. */
  private async react(kind: string): Promise<void> {
    const lines = REACTIONS[kind] ?? [];
    if (!lines.length) return;
    const count = Math.random() < 0.45 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const delay = Math.round(rand(3000, 12000));
      const t = setTimeout(() => {
        void (async () => {
          const pool = BOTS.filter((x) => x.persona !== 'mute' && this.canSpeak(x, 45_000));
          if (!pool.length) return;
          const bot = pick(pool);
          const text = pick(lines);
          if (this.recentText.has(text) && Date.now() - (this.recentText.get(text) ?? 0) < 6 * 3600_000) return;
          await this.say(bot, 'all', text);
        })();
      }, delay);
      t.unref?.();
    }
  }

  /** 서버 확성기 — 최소 5분 간격, 평균 10~15분에 1건. */
  async broadcast(text: string, tone: 'gold' | 'blood' = 'gold', force = false): Promise<boolean> {
    const now = Date.now();
    if (!force && now < this.nextBroadcastAt) return false;
    this.nextBroadcastAt = now + Math.round(rand(BROADCAST_SPAN_MS.min, BROADCAST_SPAN_MS.max));
    const id = randomUUID();
    await this.db.run(
      'INSERT INTO chat_messages (id, channel, guild_id, character_id, author, text, tone, ts, is_bot, announce) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1)',
      id,
      'system',
      '',
      '',
      '서버 공지',
      text,
      tone,
      now,
    );
    this.feed.push({ id, channel: 'system', guildId: '', characterId: '', author: '서버 공지', text, tone, ts: now, isBot: false, announce: true });
    if (this.feed.length > 240) this.feed.splice(0, this.feed.length - 240);
    return true;
  }

  /**
   * 제작자 각인 명예 — 다른 장인이 만든 각인 장비로 고강 성공·보스 처치 시 원 제작자를 함께 알린다.
   * 주 문구(20자 안팎)와 보조 문구(제작자)를 두 줄로 나눠 4초간 보여준다.
   */
  async announceCraft(owner: string, main: string, crafter: string): Promise<void> {
    if (!crafter || crafter === owner) return;
    await this.broadcast(`${owner}님 ${main}\n${crafter} 장인 제작`, 'gold');
  }

  async pulse(kind: 'broadcast' | 'market' | 'boss' | 'enhance' | 'craft', owner = '임근영'): Promise<void> {
    if (kind === 'craft') {
      // 제작자 각인 명예 — 주 문구 + 보조 문구 두 줄(확성기 높이 안에서 4초).
      await this.broadcast(`${owner}님 +12 강화 성공\n철무덤 장인 제작`, 'gold', true);
      return;
    }
    if (kind === 'broadcast') {
      const bot = pick(BOTS);
      await this.broadcast(`${iga(bot.name)} ${pick(['재의 군주', '심연의 아가리'])}를 처치했습니다`, 'gold', true);
      await this.react('boss_kill');
      return;
    }
    if (kind === 'boss') {
      await this.broadcast(`${iga(pick(BOTS).name)} 재의 군주를 처치했습니다`, 'gold', true);
      return;
    }
    if (kind === 'enhance') {
      const bot = pick(BOTS.filter((x) => x.persona === 'enhancer'));
      await this.broadcast(`${bot.name}의 심연 대검 +12 강화 성공`, 'gold', true);
      await this.react('enhance_up');
      return;
    }
    await this.botBuyOnce(true);
  }

  // ------------------------------------------------------------------ 거래소
  private async botListOnce(): Promise<void> {
    // v3 거래소 — 희귀 잼·보조잼·스킨조각·방지권·비약 등을 봇이 올린다.
    const v3 = await v3BotList(this.db);
    if (v3) {
      const bot0 = BOT_BY_ID[v3.botId];
      if (bot0) await this.say(bot0, 'trade', v3.text);
    }
  }

  /** 실제 유저 체결만 기준가로 쓴다(봇 거래가 시세를 만들고 그 시세로 다시 사는 순환 금지). */
  private async realRef(tier: number): Promise<number> {
    const since = Date.now() - 7 * 24 * 3600_000;
    const rows = await this.db.all<{ price: number }>(
      `SELECT t.price FROM market_trades t
         JOIN characters s ON s.id = t.seller_id
         JOIN characters b ON b.id = t.buyer_id
        WHERE t.tier = ? AND t.ts > ? AND s.is_bot = 0 AND b.is_bot = 0
        ORDER BY t.price ASC`,
      tier,
      since,
    );
    if (rows.length >= 5) return Number(rows[Math.floor(rows.length / 2)].price);
    return C.GEAR[tier]?.craft_gold ?? 10000;
  }

  private dayKey(): string {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  /** 오늘 봇이 산 건수 — DB 의 실제 체결 기록으로 센다(재시작해도 한도가 되돌아가지 않는다). */
  private async botBuysToday(): Promise<number> {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const row = await this.db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM market_trades t JOIN characters b ON b.id = t.buyer_id
        WHERE b.is_bot = 1 AND t.ts >= ?`,
      d.getTime(),
    );
    return Number(row?.n ?? 0);
  }

  /** v3 거래소 — 유저가 올린 적정가 품목을 봇이 산다(일일 한도·지갑 범위 안). */
  async botBuyOnce(force = false): Promise<boolean> {
    const v3 = await v3BotBuy(this.db, force);
    if (v3) {
      const bot0 = BOT_BY_ID[v3.botId];
      if (bot0) await this.say(bot0, 'trade', v3.text);
      return true;
    }
    return false;
  }


  // ------------------------------------------------------------------ 필드
  /** 지금 같은 지역에 있는 모험가 — 연출용(전투·보상에 영향 없음). */
  async nearby(region: string, limit = 3): Promise<{ id: string; name: string; gender: string; hair: string; outfit: string; weapon: string; activity: string; region: string }[]> {
    const rows = await this.db.all<{ id: string; name: string; gender: string; hair: string; outfit: string; weapon: string; region: string }>(
      'SELECT id, name, gender, hair, outfit, weapon, region FROM characters WHERE is_bot = 1 AND id LIKE \'bot_%\' AND region = ? ORDER BY ABS(LENGTH(id) - 5), id',
      region,
    );
    const pool = rows.length ? rows : await this.db.all<{ id: string; name: string; gender: string; hair: string; outfit: string; weapon: string; region: string }>(
      'SELECT id, name, gender, hair, outfit, weapon, region FROM characters WHERE is_bot = 1 AND id LIKE \'bot_%\' ORDER BY id',
    );
    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.max(1, Math.min(3, limit)));
    return shuffled.map((r) => ({ ...r, activity: pick(['hunt', 'hunt', 'gather', 'fish']) }));
  }

  /** 확성기·채팅 폴링용 — since 이후 메시지. */
  async messagesSince(since: number, limit = 80): Promise<LiveMessage[]> {
    const rows = await this.db.all<{
      id: string;
      channel: string;
      guild_id: string;
      character_id: string;
      author: string;
      text: string;
      tone: string;
      ts: number;
      is_bot: number;
      announce: number;
    }>('SELECT id, channel, guild_id, character_id, author, text, tone, ts, is_bot, announce FROM chat_messages WHERE ts > ? ORDER BY ts ASC LIMIT ?', since, limit);
    return rows.map((r) => ({
      id: r.id,
      channel: r.channel as LiveMessage['channel'],
      guildId: r.guild_id,
      characterId: r.character_id,
      author: r.author,
      text: r.text,
      tone: (r.tone as LiveMessage['tone']) || '',
      ts: Number(r.ts),
      isBot: Number(r.is_bot) === 1,
      announce: Number(r.announce) === 1,
    }));
  }
}

const T3NAME = (tier: number): string => `T${Math.max(1, Math.min(5, Number(tier) || 1))}`;
