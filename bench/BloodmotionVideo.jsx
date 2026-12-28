import React, {useLayoutEffect, useRef, useState} from 'react';
import {useCurrentFrame, useDelayRender, staticFile} from 'remotion';

export function duration(film) {
  return film.scenes.reduce((sum, scene) => sum + scene.frames, 0);
}

let font;
function loadFont() {
  if (!font) {
    const face = new FontFace('BloodmotionGeist', 'url(' + staticFile('Geist.ttf') + ')');
    font = face.load().then(loaded => document.fonts.add(loaded));
  }
  return font;
}

function ease(frame, length, distance) {
  const t = Math.max(0, Math.min(length, length - frame));
  return distance - Math.floor(distance * t ** 3 / length ** 3);
}

function draw(context, film, elapsed) {
  const total = duration(film);
  let frame = elapsed;
  let index = 0;
  while (frame >= film.scenes[index].frames) {
    frame -= film.scenes[index++].frames;
  }
  const scene = film.scenes[index];
  const paper = '#f6f5ed', ink = '#151622', blue = '#2834eb', lime = '#e1ff61';
  const card = !scene.bars?.length;
  const closing = card && index > 0;
  const bg = closing ? lime : card ? blue : paper;
  const fg = card && !closing ? paper : ink;
  const accent = card && !closing ? lime : blue;
  const rect = (x, y, w, h, color) => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };
  const text = (value, x, y, size, color, max, align = 'left') => {
    context.fillStyle = color;
    context.textAlign = align;
    context.fontKerning = 'none';
    context.font = size + 'px BloodmotionGeist';
    context.letterSpacing = -size * 0.035 + 'px';
    const width = context.measureText(value).width;
    if (width > max) {
      size = Math.floor(size * max / width);
      context.font = size + 'px BloodmotionGeist';
      context.letterSpacing = -size * 0.035 + 'px';
    }
    context.fillText(value, x, y);
  };

  rect(0, 0, 1280, 720, bg);
  for (let i = 0; i < 3; i++) rect(64 + 12*i, 46 - i*4, 8, 24, accent);
  text(film.series, 118, 64, 26, fg, 950);
  text((index+1) + '  /  ' + film.scenes.length, 1216, 64, 26, fg, 160, 'right');
  if (card) {
    for (let col = 0; col < 10; col++) {
      const x = 798 + col * 54 + 480 - ease(frame - col, 24, 480);
      const phase = (frame + 60 - col * 6) % 60;
      const t = phase < 30 ? phase - 15 : 45 - phase;
      const wave = Math.trunc(t * (30 - Math.abs(t)) / 6);
      for (let row = 0; row < 7; row++) {
        if ((row + col) % 2 === 0)
          rect(x, 176 + wave + row * 54, 54, 54, row === 4 && col === 2 ? accent : fg);
      }
    }
    text(scene.title, 56, 358 - ease(frame, 20, 44), 128, fg, 700);
    text(scene.subtitle, 56, 504 - ease(frame-4, 22, 62), 128, accent, 700);
  } else {
    text(scene.title, 60, 218 - ease(frame, 16, 30), 86, ink, 1150);
    const peak = Math.max(1, ...scene.bars.map(row => row.value));
    scene.bars.forEach((row, i) => {
      const y = 298 + i * 162;
      const fill = i === 0 ? blue : ink;
      const step = ease(frame - 6 - i * 3, 32, 10000);
      const value = Math.round(row.value * step / 10000);
      const width = Math.floor(row.value * 1152 * step / (peak * 10000));
      text(row.label, 64, y, 38, ink, 640);
      text(value + ' ' + scene.unit, 1216, y, 54, fill, 460, 'right');
      rect(64, y+22, 1152, 54, '#e2e1da');
      rect(64, y+22, width, 54, fill);
      for (let tick = 1; tick < 20; tick++)
        rect(64 + Math.floor(1152*tick/20), y+22, 2, 10, paper);
    });
  }
  rect(64, 598, 1152, 2, fg);
  text(scene.caption, 64, 668 - ease(frame-4, 14, 8), 32, fg, 1152);
  rect(0, 710, Math.floor((elapsed+1)*1280/total), 10, accent);
  const left = scene.frames - frame;
  if (left <= 9 && index+1 < film.scenes.length)
    rect(0, 0, ease(10-left, 9, 1280), 720, '#ff592f');
  if (index > 0 && frame < 9)
    rect(ease(frame, 9, 1280), 0, 1280, 720, '#ff592f');
}

export function BloodmotionVideo({film}) {
  const ref = useRef(null);
  const frame = useCurrentFrame();
  const {delayRender, continueRender, cancelRender} = useDelayRender();
  const [handle] = useState(() => delayRender('Load Bloodmotion font'));
  useLayoutEffect(() => {
    let active = true;
    loadFont().then(() => {
      if (!active) return;
      const current = Math.max(0, Math.min(Math.floor(frame), duration(film) - 1));
      draw(ref.current.getContext('2d'), film, current);
      continueRender(handle);
    }).catch(cancelRender);
    return () => { active = false; };
  }, [film, frame, handle, continueRender, cancelRender]);
  return <canvas width={1280} height={720} style={{width: '100%', height: '100%'}} ref={ref} />;
}

// The optional native adapter can use the same props without mounting a DOM.
BloodmotionVideo.bloodmotionTimeline = ({film}) => film;
