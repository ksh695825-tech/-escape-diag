/* ===== 설정 파일: 선생님이 바꾸는 곳 (바꾼 뒤 GitHub에 config.js만 다시 올리면 돼요) ===== */
window.ESCAPE_CONFIG = {
  // Apps Script 웹앱 URL(…/exec). 비워 두면 '시연 모드'로 동작하고 시트에 저장되지 않아요.
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwlCmXQzNfqvK8taHF5NnKtm3dwks5IzAxQkl3kPQQvZvhnW-8EkulvOuMspbZDE5gn/exec',

  // 공유 키: apps-script/Code.gs 맨 위 SHARED_KEY 와 똑같아야 기록돼요. (가짜 응답을 막는 정도의 장치)
  SHARED_KEY: 'esc-mxzspg3MULbSiLIU0EV6cZhb',

  // 회차: 점검할 때마다 바꿔요. 예) '1회(OT)' → '2회' → '3회' → … → '사후'
  ROUND: '1회(OT)',

  // 기준점 T: 방 점수(3~9점)가 T 이하이면 "부족"
  THRESHOLD: 6,

  // 방 1·2·3을 마치면 보여 주는 숫자 (각각 0~9 한 자리)
  NUMBERS: [3, 7, 5],

  // 최종 계산 문제. label 은 학생에게 보이는 문장, calc 는 실제 계산식 (정답은 0~99)
  FORMULA: {
    label: '방 1 숫자 × 방 2 숫자 + 방 3 숫자',
    calc: (n1, n2, n3) => n1 * n2 + n3,
  },

  // 최종 계산 입력 기회
  MAX_TRIES: 2,

  // 내 숫자 노트: 지금까지 얻은 숫자를 화면 아래에 보여 줄지 (기본 끔)
  NUMBER_NOTE: false,
};
