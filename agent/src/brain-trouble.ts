// AI(뇌) 호출이 막힌 까닭을 알아보고, 사용자가 할 일을 한 줄로 알려 준다.
// - 「구조화 결과 없음 — Failed to authenticate: OAuth session expired」처럼 SDK 가 내는 영어 원문은 무엇을 해야 할지 알 수 없다
//   → 까닭(auth·tls·limit·network)별로 「어떻게 하면 되는지」 말한다.
// - 로그인이 풀린 동안은 정기 작업(브리핑·진행 확인·학습·지식그래프)이 5분마다 실패하며 로그를 쌓지 않게 쉰다.
//   RETRY_MS 마다 한 번은 다시 해 보고, 한 번이라도 되면 바로 풀린다(다시 로그인하면 앱을 껐다 켤 필요 없음).
// 키 방식 뇌(Gemini·OpenAI·Claude API·Genspark)의 401·403 은 providers.ts 가 따로 기억한다(키 지문). 여기는 그 밖의 오류(주로 Claude Code·Codex CLI 로그인).
import { t } from "./i18n.ts";

export type BrainTroubleKind = "auth" | "tls" | "limit" | "network";
export type BrainTrouble = { kind: BrainTroubleKind; at: number; raw: string };

export const RETRY_MS = 30 * 60e3;

const PATTERNS: [BrainTroubleKind, RegExp][] = [
  ["auth", /failed to authenticate|oauth (session|token)[^.]*expired|could not be refreshed|invalid api key|not logged in|please run \/login|authentication_error|\b401\b.*unauthori[sz]ed/i],
  ["tls", /certificate|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|CERT_HAS_EXPIRED|tls[- ]inspect/i],
  ["limit", /rate[_ ]limit|usage limit|\b429\b|quota|overloaded/i],
  ["network", /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|unable to connect|network error|fetch failed/i],
];

export function classifyBrainError(msg: unknown): BrainTroubleKind | undefined {
  const s = String((msg as any)?.message ?? msg ?? "");
  for (const [kind, re] of PATTERNS) if (re.test(s)) return kind;
  return undefined;
}

// 까닭별 사용자 안내(무엇을 하면 되는지)
export function brainTroubleText(kind: BrainTroubleKind, provider = "claude-code"): string {
  if (kind === "auth") return provider === "codex" ? t("say.brain_auth_codex") : t("say.brain_auth_claude");
  return t(`say.brain_${kind}`);
}

let current: BrainTrouble | undefined;
let onChange: (() => void) | undefined;
export function onBrainTroubleChange(fn: (() => void) | undefined) { onChange = fn; }
const changed = () => { try { onChange?.(); } catch { /* 알림 실패는 무시 */ } };

// 실패를 기록한다 → 까닭(모르는 오류면 undefined, 기록도 안 한다)
export function noteBrainError(e: unknown, now = Date.now()): BrainTroubleKind | undefined {
  const kind = classifyBrainError(e);
  if (!kind) return undefined;
  const was = current?.kind;
  current = { kind, at: now, raw: String((e as any)?.message ?? e).slice(0, 300) };
  if (was !== kind) changed();
  return kind;
}
// 한 번이라도 되면 푼다
export function noteBrainOk() {
  if (!current) return;
  current = undefined;
  changed();
}
export function brainTrouble(): BrainTrouble | undefined { return current; }

// 정기 작업을 쉴까: 로그인 문제(auth)일 때만, 마지막 실패에서 RETRY_MS 안이면. 사용자가 직접 한 일(지금 브리핑·채팅)은 막지 않는다
export function brainPaused(now = Date.now()): boolean {
  return current?.kind === "auth" && now - current.at < RETRY_MS;
}

export function resetBrainTrouble() { current = undefined; }
