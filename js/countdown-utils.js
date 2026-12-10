export const URGENT_COUNTDOWN_SECONDS = 10;
export const CRITICAL_COUNTDOWN_SECONDS = 3;

export function getCountdownUrgency(timeLeft) {
  if (!Number.isFinite(timeLeft) || timeLeft <= 0 || timeLeft > URGENT_COUNTDOWN_SECONDS) {
    return 'none';
  }
  return timeLeft <= CRITICAL_COUNTDOWN_SECONDS ? 'critical' : 'urgent';
}

export function shouldTriggerUrgentTick(prevTimeLeft, nextTimeLeft) {
  return (
    Number.isFinite(nextTimeLeft) &&
    nextTimeLeft !== prevTimeLeft &&
    nextTimeLeft >= 1 &&
    nextTimeLeft <= URGENT_COUNTDOWN_SECONDS
  );
}

export function shouldTriggerTimeUpTone(prevTimeLeft, nextTimeLeft) {
  return Number.isFinite(prevTimeLeft) && prevTimeLeft > 0 && nextTimeLeft === 0;
}

export function getCountdownTickTone(timeLeft) {
  if (!Number.isFinite(timeLeft) || timeLeft < 0 || timeLeft > URGENT_COUNTDOWN_SECONDS) {
    return null;
  }
  if (timeLeft === 0) {
    return { freq: 320, dur: 0.26, type: 'triangle', volume: 0.13 };
  }
  if (timeLeft <= CRITICAL_COUNTDOWN_SECONDS) {
    return {
      freq: 680 + (CRITICAL_COUNTDOWN_SECONDS - timeLeft) * 80,
      dur: 0.09,
      type: 'triangle',
      volume: 0.14,
    };
  }
  return {
    freq: 480 + (URGENT_COUNTDOWN_SECONDS - timeLeft) * 15,
    dur: 0.065,
    type: 'triangle',
    volume: 0.1,
  };
}
