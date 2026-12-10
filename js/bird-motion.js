export const TAKEOFF_FRAME_COUNT = 6;
export const TAKEOFF_DURATION_MS = 700;
export const CAUGHT_DURATION_MS = 760;

export function showTakeoff(element, bird) {
  if (!element || !bird) return;
  const img = element.querySelector('img');
  if (!img) return;

  let sprite = img.parentElement;
  if (!sprite || !sprite.classList.contains('bird-sprite')) {
    sprite = element.ownerDocument.createElement('span');
    sprite.className = 'bird-sprite';
    img.replaceWith(sprite);
    sprite.appendChild(img);
  }

  img.src = bird.takeoff;
  img.classList.add('bird-sprite-sheet');
  element.style.setProperty('--sprite-frames', String(bird.takeoffFrames || TAKEOFF_FRAME_COUNT));
  element.style.setProperty('--flap-duration', `${bird.flapMs || 340}ms`);

  const flyLeft = element.classList.contains('flip') !== Boolean(bird.facesLeft);
  element.classList.toggle('fly-left', flyLeft);
  element.classList.add('taking-off');
}
