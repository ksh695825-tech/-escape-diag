/* 유형 판정 (교사용 계산, 학생 화면에는 절대 표시하지 않음)
 * 자동 판정은 잠정 결과이며 최종 유형은 교사가 시트의 '교사 수정' 칸에서 확정한다.
 * P: 방1 점수(3~9, 미완료면 null)  M: 방2 점수(3~9, 미완료면 null)  T: 기준점(이하면 부족)
 * block: 방3 막히는 점 { t, signal: '계획'|'자료'|'기타' } 또는 null(아직 방3 전)
 */
window.judge = function judge(P, M, block, T) {
  const PLAN = '계획', MAT = '자료 활용', CHECK = '교사 확인 필요';
  if (P == null || M == null) {
    const miss = [P == null ? '방1' : '', M == null ? '방2' : ''].filter(Boolean).join('·');
    return { type: '판정 불가', center: '', side: '', basis: `${miss} 미완료` };
  }
  const pLow = P <= T, mLow = M <= T;
  const blockNote = block ? `막히는 점=${block.signal}("${block.t}")` : '막히는 점=미응답';
  const rule = `기준 T=${T} 이하 부족`;
  let type, center = '', side = '', basis;

  if (pLow && !mLow) {
    type = '계획 달성 미흡형'; center = PLAN; // 병행 칸은 비움
    basis = [`방1=${P}, 방2=${M}`, rule, '방1만 부족', blockNote];
  } else if (mLow && !pLow) {
    type = '자료 활용 미흡형'; center = MAT;
    basis = [`방1=${P}, 방2=${M}`, rule, '방2만 부족', blockNote];
  } else if (pLow && mLow) {
    type = '둘 다 부족';
    if (P !== M) {
      const planLower = P < M;
      center = planLower ? PLAN : MAT;
      side = planLower ? MAT : PLAN;
      basis = [`방1=${P}, 방2=${M}`, rule, `둘 다 부족, ${planLower ? '방1' : '방2'}이 더 낮음`, blockNote];
    } else {
      const sig = block ? block.signal : '미응답';
      if (sig === '계획') { center = PLAN; side = MAT; }
      else if (sig === '자료') { center = MAT; side = PLAN; }
      else { center = CHECK; side = CHECK; }
      basis = [`방1=${P}, 방2=${M} 동점, 막히는 점=${sig}`];
      if (block) basis.push(`응답 "${block.t}"`);
      basis.push(rule);
      if (center === CHECK) basis.push(block ? '신호로 정해지지 않아 교사 확인 필요' : '방3 전이라 교사 확인 필요');
    }
  } else {
    type = '기준 이상';
    const ref = P < M ? '참고: 계획이 상대적으로 낮음' : M < P ? '참고: 자료 활용이 상대적으로 낮음' : '참고: 두 영역 점수 같음';
    basis = [`방1=${P}, 방2=${M}`, rule, ref, blockNote];
  }
  return { type, center, side, basis: basis.join(' / ') };
};
