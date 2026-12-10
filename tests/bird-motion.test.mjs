import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${filePath} is not a valid PNG`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
    bytes: buf.length,
  };
}

test('departure switches each species to its own sprite sheet', async () => {
  const { BIRDS, BIRDS_BY_ID } = await import('../js/birds.js');
  const { TAKEOFF_FRAME_COUNT, showTakeoff } = await import('../js/bird-motion.js');

  assert.equal(BIRDS_BY_ID.size, BIRDS.length);

  for (const bird of BIRDS) {
    assert.equal(BIRDS_BY_ID.get(bird.id), bird);
    const { document } = new JSDOM('<div class="bird flip"><img alt="" /></div>').window;
    const el = document.querySelector('.bird');
    showTakeoff(el, bird);

    const img = el.querySelector('img');
    const sprite = el.querySelector('.bird-sprite');
    assert.ok(sprite, `Missing .bird-sprite wrapper for ${bird.name}`);
    assert.equal(img.parentElement, sprite);
    assert.equal(img.getAttribute('src'), bird.takeoff);
    assert.ok(img.classList.contains('bird-sprite-sheet'));
    assert.ok(el.classList.contains('taking-off'));
    assert.ok(el.classList.contains('flip'));
    assert.equal(el.style.getPropertyValue('--sprite-frames'), String(TAKEOFF_FRAME_COUNT));
    assert.equal(el.style.getPropertyValue('--flap-duration'), `${bird.flapMs}ms`);
    assert.ok(fs.existsSync(bird.takeoff), `Missing flying image for ${bird.name}`);

    // Calling showTakeoff again must reuse the existing .bird-sprite wrapper.
    showTakeoff(el, bird);
    assert.equal(el.querySelectorAll('.bird-sprite').length, 1);
  }
});

test('departure matches takeoff direction to perched facing direction', async () => {
  const { BIRDS_BY_ID } = await import('../js/birds.js');
  const { showTakeoff } = await import('../js/bird-motion.js');

  const robin = BIRDS_BY_ID.get('american_robin');
  const thrush = BIRDS_BY_ID.get('hermit_thrush');

  const makeBirdEl = (flipped) =>
    new JSDOM(`<div class="bird${flipped ? ' flip' : ''}"><img alt="" /></div>`).window.document.querySelector('.bird');

  const robinRight = makeBirdEl(false);
  showTakeoff(robinRight, robin);
  assert.equal(robinRight.classList.contains('fly-left'), false);

  const robinLeft = makeBirdEl(true);
  showTakeoff(robinLeft, robin);
  assert.equal(robinLeft.classList.contains('fly-left'), true);

  const thrushLeft = makeBirdEl(false);
  showTakeoff(thrushLeft, thrush);
  assert.equal(thrushLeft.classList.contains('fly-left'), true);

  const thrushRight = makeBirdEl(true);
  showTakeoff(thrushRight, thrush);
  assert.equal(thrushRight.classList.contains('fly-left'), false);
});

test('every species takeoff sprite sheet is an optimized 6-frame RGBA strip', async () => {
  const { BIRDS } = await import('../js/birds.js');
  const { TAKEOFF_FRAME_COUNT } = await import('../js/bird-motion.js');

  for (const bird of BIRDS) {
    const info = readPngHeader(bird.takeoff);
    assert.equal(info.colorType, 6, `${bird.takeoff} must be RGBA (colorType 6)`);
    assert.equal(info.height, 320, `${bird.takeoff} height must be 320`);
    assert.equal(info.width, info.height * TAKEOFF_FRAME_COUNT, `${bird.takeoff} must have ${TAKEOFF_FRAME_COUNT} square frames`);
    assert.ok(info.bytes < 700 * 1024, `${bird.takeoff} size ${info.bytes} exceeds 700 KB budget`);
  }
});

test('service worker precaches every species takeoff sprite sheet', async () => {
  const { BIRDS } = await import('../js/birds.js');
  const swSource = fs.readFileSync('sw.js', 'utf8');

  for (const bird of BIRDS) {
    assert.ok(swSource.includes(`./${bird.takeoff}`), `sw.js missing ${bird.takeoff}`);
  }
});
