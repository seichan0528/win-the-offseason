import { VETERAN_YEARS } from './format';

/** 「◯年目」の表示。プロ20年目以上（VETERAN_YEARS 超）のベテランは、文字だけを虹色にする（全画面共通） */
export function ProYears({ n }: { n: number }) {
  return n > VETERAN_YEARS ? <span className="vet-years">{n}年目</span> : <>{n}年目</>;
}
