export type TopicArtTheme =
  | 'vision'
  | 'speech'
  | 'ml_data'
  | 'robotics'
  | 'genai'
  | 'ethics'
  | 'concept';

export function detectTopicArtTheme(text: string): TopicArtTheme {
  const s = text.toLowerCase();
  if (/camera|vision|pixel|photo|face|image|scan|detect|eye|picture|video|lens/.test(s)) {
    return 'vision';
  }
  if (/voice|speech|sound|mic|speaker|audio|listen|language|nlp|caption|talk|word|translate/.test(s)) {
    return 'speech';
  }
  if (/data|dataset|train|label|pattern|sort|classif|machine learning|model|predict|chart|group/.test(s)) {
    return 'ml_data';
  }
  if (/robot|drone|sensor|motor|car|self-driving|automat|wheel|gear|hardware|machine/.test(s)) {
    return 'robotics';
  }
  if (/prompt|chatbot|generative|genai|create|art|music|write|story|compose|design|paint/.test(s)) {
    return 'genai';
  }
  if (/safety|privacy|bias|fair|ethic|responsible|deepfake|security|trust|rule|protect|fake/.test(s)) {
    return 'ethics';
  }
  return 'concept';
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGear(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  teeth: number,
  angle: number,
  color: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? outerR : outerR * 0.78;
    const a = (i * Math.PI) / teeth;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number,
  color: string
) {
  ctx.save();
  ctx.beginPath();
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function drawAnimatedTopicStage(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  t: number,
  theme: TopicArtTheme,
  stageLabel: string,
  subtopics: string[]
) {
  const cx = x + w / 2;
  const cy = y + h / 2 + 8;

  ctx.save();
  // Cartoon stage backdrop panel
  roundRect(ctx, x, y, w, h, 20);
  const bgGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  bgGrad.addColorStop(0, '#0B1B4A');
  bgGrad.addColorStop(0.55, '#12306E');
  bgGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#38BDF8';
  ctx.stroke();

  // Clip animated contents cleanly inside the stage window
  roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 18);
  ctx.clip();

  // Subtle moving grid lines for energetic animated explainer vibe
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.lineWidth = 1;
  const gridShift = (t * 22) % 28;
  for (let gx = x - 28 + gridShift; gx < x + w; gx += 28) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y; gy < y + h; gy += 28) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  // Animated floating header pill inside the art window
  const badgeText = stageLabel.toUpperCase().slice(0, 26);
  ctx.font = 'bold 11px system-ui, sans-serif';
  const bw = Math.min(w - 28, Math.max(110, ctx.measureText(badgeText).width + 22));
  roundRect(ctx, x + 12, y + 12, bw, 24, 8);
  ctx.fillStyle = '#FBB03B';
  ctx.fill();
  ctx.fillStyle = '#0B1B4A';
  ctx.textAlign = 'left';
  ctx.fillText(badgeText, x + 23, y + 28);

  if (theme === 'vision') {
    // Animated Camera Pixel Grid + Scanning Laser Beam + Detection Box
    const gridCols = 4;
    const gridRows = 4;
    const tile = 32;
    const gx0 = cx - (gridCols * tile) / 2;
    const gy0 = cy - (gridRows * tile) / 2 - 4;
    const colors = ['#38BDF8', '#34D399', '#FBB03B', '#A78BFA', '#F472B6', '#60A5FA'];

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 4 + r * 0.9 + c * 1.1);
        ctx.fillStyle = colors[(r * 3 + c) % colors.length];
        ctx.globalAlpha = pulse;
        roundRect(ctx, gx0 + c * tile + 3, gy0 + r * tile + 3, tile - 6, tile - 6, 5);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // Sweeping laser scan bar
    const scanY = gy0 + ((Math.sin(t * 2.4) + 1) / 2) * (gridRows * tile);
    const laserGrad = ctx.createLinearGradient(gx0 - 16, scanY - 12, gx0 - 16, scanY + 12);
    laserGrad.addColorStop(0, 'rgba(52, 211, 153, 0)');
    laserGrad.addColorStop(0.5, 'rgba(52, 211, 153, 0.95)');
    laserGrad.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = laserGrad;
    ctx.fillRect(gx0 - 18, scanY - 10, gridCols * tile + 36, 20);

    // Animated corner detection frame
    const boxPad = 8 + Math.sin(t * 3.5) * 3;
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 4;
    ctx.strokeRect(
      gx0 - boxPad,
      gy0 - boxPad,
      gridCols * tile + boxPad * 2,
      gridRows * tile + boxPad * 2
    );

    // Detected tag
    roundRect(ctx, cx - 64, gy0 + gridRows * tile + 16, 128, 26, 8);
    ctx.fillStyle = '#16A34A';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OBJECT DETECTED ✓', cx, gy0 + gridRows * tile + 33);
  } else if (theme === 'speech') {
    // Animated Concentric Sound Waves + Microphone + Equalizer Bars
    for (let i = 0; i < 3; i++) {
      const waveProg = (t * 0.8 + i * 0.33) % 1;
      const rad = 32 + waveProg * 76;
      ctx.strokeStyle = `rgba(56, 189, 248, ${1 - waveProg})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy - 12, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center mic capsule
    roundRect(ctx, cx - 22, cy - 42, 44, 62, 22);
    ctx.fillStyle = '#FBB03B';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Mic stand
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy - 6, 30, 0, Math.PI, false);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy + 24);
    ctx.lineTo(cx, cy + 40);
    ctx.moveTo(cx - 20, cy + 40);
    ctx.lineTo(cx + 20, cy + 40);
    ctx.stroke();

    // Animated equalizer bars along bottom
    const barCount = 11;
    const barSpacing = 18;
    const bx0 = cx - ((barCount - 1) * barSpacing) / 2;
    for (let i = 0; i < barCount; i++) {
      const amp = 10 + Math.abs(Math.sin(t * 7 + i * 0.7)) * 32;
      ctx.fillStyle = i % 2 === 0 ? '#38BDF8' : '#A78BFA';
      roundRect(ctx, bx0 + i * barSpacing - 5, y + h - 22 - amp, 10, amp, 4);
      ctx.fill();
    }
  } else if (theme === 'ml_data') {
    // Animated Data Cards Flowing into Spinning AI Brain Gear -> Sorted Buckets
    const coreX = cx;
    const coreY = cy - 4;
    drawGear(ctx, coreX, coreY, 44, 16, 10, t * 1.4, '#0284C7');
    drawGear(ctx, coreX + 36, coreY - 30, 22, 8, 7, -t * 2.1, '#FBB03B');

    // Incoming data particles
    const shapes = ['#F472B6', '#34D399', '#FBB03B'];
    for (let i = 0; i < 6; i++) {
      const p = (t * 0.55 + i / 6) % 1;
      const sx = x + 18 + p * (coreX - x - 34);
      const sy = coreY + Math.sin(p * Math.PI * 2 + i) * 26;
      ctx.fillStyle = shapes[i % shapes.length];
      roundRect(ctx, sx - 10, sy - 10, 20, 20, 5);
      ctx.fill();
    }

    // Sorted output buckets on right
    const bucketColors = ['#34D399', '#F472B6', '#FBB03B'];
    for (let i = 0; i < 3; i++) {
      const by = coreY - 52 + i * 44;
      const bx = x + w - 62;
      const pulse = 1 + Math.sin(t * 4 + i * 1.4) * 0.08;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(coreX + 38, coreY);
      ctx.lineTo(bx - 6, by + 14);
      ctx.stroke();
      ctx.setLineDash([]);

      roundRect(ctx, bx, by, 44 * pulse, 28, 8);
      ctx.fillStyle = bucketColors[i];
      ctx.fill();
      ctx.fillStyle = '#0B1B4A';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(['A', 'B', 'C'][i], bx + 22, by + 18);
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DATA  →  PATTERNS  →  SMART RESULT', cx, y + h - 18);
  } else if (theme === 'robotics') {
    // Animated Smart Moving Car/Bot + Pulsing Sensor Radar + Rotating Gears
    drawGear(ctx, x + 54, y + 84, 28, 10, 8, t * 1.8, '#38BDF8');
    drawGear(ctx, x + 94, y + 114, 20, 7, 7, -t * 2.4, '#FBB03B');

    // Road curve
    const roadY = cy + 38;
    ctx.fillStyle = '#334155';
    roundRect(ctx, x + 18, roadY, w - 36, 30, 10);
    ctx.fill();
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 14]);
    ctx.lineDashOffset = -t * 60;
    ctx.beginPath();
    ctx.moveTo(x + 28, roadY + 15);
    ctx.lineTo(x + w - 28, roadY + 15);
    ctx.stroke();
    ctx.setLineDash([]);

    // Moving robot rover
    const carX = x + 36 + (((t * 58) % (w - 132)) + (w - 132)) % (w - 132);
    const carBob = Math.sin(t * 14) * 1.5;
    roundRect(ctx, carX, roadY - 28 + carBob, 66, 28, 10);
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
    roundRect(ctx, carX + 12, roadY - 46 + carBob, 40, 22, 8);
    ctx.fillStyle = '#E0F2FE';
    ctx.fill();
    // Wheels
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(carX + 16, roadY + 2, 10, 0, Math.PI * 2);
    ctx.arc(carX + 50, roadY + 2, 10, 0, Math.PI * 2);
    ctx.fill();

    // Pulsing radar waves ahead of rover
    for (let i = 0; i < 3; i++) {
      const rp = (t * 1.6 + i * 0.33) % 1;
      ctx.strokeStyle = `rgba(52, 211, 153, ${1 - rp})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(carX + 66, roadY - 14, 10 + rp * 44, -0.7, 0.7);
      ctx.stroke();
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SENSORS  →  THINK  →  MOVE SAFELY', cx, y + h - 18);
  } else if (theme === 'genai') {
    // Animated Sparkling Idea Bulb + Orbiting Art/Text/Music Icons
    const glow = ctx.createRadialGradient(cx, cy - 8, 12, cx, cy - 8, 88 + Math.sin(t * 4) * 8);
    glow.addColorStop(0, 'rgba(251, 176, 59, 0.85)');
    glow.addColorStop(1, 'rgba(251, 176, 59, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy - 8, 92, 0, Math.PI * 2);
    ctx.fill();

    // Bulb
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(cx, cy - 18, 36 + Math.sin(t * 5) * 2, 0, Math.PI * 2);
    ctx.fill();
    roundRect(ctx, cx - 18, cy + 12, 36, 22, 6);
    ctx.fillStyle = '#94A3B8';
    ctx.fill();

    // Orbiting spark badges
    const orbitTags = ['TEXT', 'ART', 'MUSIC', 'CODE'];
    const orbitCols = ['#38BDF8', '#F472B6', '#34D399', '#A78BFA'];
    for (let i = 0; i < 4; i++) {
      const ang = t * 1.15 + (i * Math.PI) / 2;
      const ox = cx + Math.cos(ang) * 98;
      const oy = cy - 6 + Math.sin(ang) * 58;
      roundRect(ctx, ox - 28, oy - 14, 56, 28, 10);
      ctx.fillStyle = orbitCols[i];
      ctx.fill();
      ctx.fillStyle = '#0B1B4A';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(orbitTags[i], ox, oy + 4);
      drawStar(ctx, ox + 26, oy - 14, 4, 7, 3, '#FFFFFF');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PROMPT  →  CREATE  →  IMAGINE', cx, y + h - 18);
  } else if (theme === 'ethics') {
    // Animated Glowing Safety Shield + Gentle Balance Beam
    const pulse = 1 + Math.sin(t * 3.5) * 0.05;
    ctx.save();
    ctx.translate(cx, cy - 16);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.lineTo(44, -34);
    ctx.lineTo(38, 16);
    ctx.lineTo(0, 48);
    ctx.lineTo(-38, 16);
    ctx.lineTo(-44, -34);
    ctx.closePath();
    ctx.fillStyle = '#16A34A';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#DCFCE7';
    ctx.stroke();

    // Checkmark inside shield
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-16, -2);
    ctx.lineTo(-4, 12);
    ctx.lineTo(18, -14);
    ctx.stroke();
    ctx.restore();

    // Animated balance bar underneath
    const tilt = Math.sin(t * 2) * 0.08;
    ctx.save();
    ctx.translate(cx, cy + 54);
    ctx.rotate(tilt);
    ctx.strokeStyle = '#FBB03B';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-78, 0);
    ctx.lineTo(78, 0);
    ctx.stroke();
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.arc(-78, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F472B6';
    ctx.beginPath();
    ctx.arc(78, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SAFE  ·  FAIR  ·  RESPONSIBLE', cx, y + h - 18);
  } else {
    // Dynamic Animated Topic & Sub-topic Mind-Map Diagram!
    const nodes = subtopics.length > 0 ? subtopics.slice(0, 4) : ['Story', 'Idea', 'Example', 'Practice'];
    const nodeCols = ['#38BDF8', '#34D399', '#F472B6', '#A78BFA'];

    nodes.forEach((label, i) => {
      const angle = t * 0.55 + (i * Math.PI * 2) / nodes.length - Math.PI / 4;
      const nx = cx + Math.cos(angle) * 98;
      const ny = cy - 4 + Math.sin(angle) * 62;

      // Flowing dashed connection beam
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -t * 28;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 4);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      ctx.setLineDash([]);

      // Orbiting sub-topic pill node
      const short = label.length > 13 ? `${label.slice(0, 12)}…` : label;
      ctx.font = 'bold 11px system-ui, sans-serif';
      const nw = Math.max(66, Math.min(118, ctx.measureText(short).width + 18));
      roundRect(ctx, nx - nw / 2, ny - 15, nw, 30, 12);
      ctx.fillStyle = nodeCols[i % nodeCols.length];
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#0B1B4A';
      ctx.textAlign = 'center';
      ctx.fillText(short, nx, ny + 4);
    });

    // Pulsing central TOPIC hub
    const hubPulse = 1 + Math.sin(t * 4) * 0.06;
    ctx.save();
    ctx.translate(cx, cy - 4);
    ctx.scale(hubPulse, hubPulse);
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fillStyle = '#FBB03B';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.fillStyle = '#0B1B4A';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TOPIC', 0, -2);
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('FOCUS', 0, 12);
    ctx.restore();
  }

  ctx.restore();
}
