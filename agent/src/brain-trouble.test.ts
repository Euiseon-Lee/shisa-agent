import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyBrainError, noteBrainError, noteBrainOk, brainPaused, brainTrouble, brainTroubleText, resetBrainTrouble, RETRY_MS } from "./brain-trouble.ts";

test("까닭 알아보기: 로그인 만료·인증서·한도·네트워크, 모르면 undefined", () => {
  assert.equal(classifyBrainError(new Error("brain: 구조화 결과 없음 — Failed to authenticate: OAuth session expired and could not be refreshed")), "auth");
  assert.equal(classifyBrainError("API Error: Unable to connect to API: SSL certificate verification failed (UNABLE_TO_VERIFY_LEAF_SIGNATURE)"), "tls");
  assert.equal(classifyBrainError("429 rate_limit_error"), "limit");
  assert.equal(classifyBrainError("getaddrinfo ENOTFOUND api.anthropic.com"), "network");
  assert.equal(classifyBrainError("brain 실패: error_during_execution"), undefined);
});

test("로그인 만료면 정기 작업이 쉬고, 30분 뒤 한 번 다시 해 보며, 한 번 되면 풀린다", () => {
  resetBrainTrouble();
  const t0 = 1_800_000_000_000;
  assert.equal(noteBrainError(new Error("Failed to authenticate"), t0), "auth");
  assert.equal(brainPaused(t0 + 60e3), true);
  assert.equal(brainPaused(t0 + RETRY_MS + 1), false);
  noteBrainOk();
  assert.equal(brainTrouble(), undefined);
  assert.equal(brainPaused(t0 + 60e3), false);
  noteBrainError("SSL certificate problem", t0);
  assert.equal(brainPaused(t0 + 60e3), false, "인증서·네트워크는 쉬지 않는다(잠깐일 수 있다)");
  assert.equal(noteBrainError("something else", t0), undefined);
  resetBrainTrouble();
});

test("안내 문구는 할 일을 말한다", () => {
  assert.match(brainTroubleText("auth", "claude-code"), /\/login/);
  assert.match(brainTroubleText("auth", "codex"), /codex login/);
});
