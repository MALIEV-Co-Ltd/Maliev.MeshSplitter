import React from 'react';
import {
  AbsoluteFill,
  Composition,
  Easing,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  registerRoot,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import './style.css';

const language = {
  en: {
    headline: [
      'One model. Four parts.',
      'Set the print volume.',
      'Inspect each part.',
      'Export and assemble.',
    ],
    volume: 'Print volume in this example',
    label: 'Selected part',
    guide: 'Assembly guide',
    files: '4 labeled STL files',
    zip: 'STL + PDF in one ZIP',
  },
  th: {
    headline: [
      'โมเดลเดียว แบ่งเป็น 4 ชิ้น',
      'กำหนดพื้นที่พิมพ์',
      'ตรวจชิ้นส่วนทีละชิ้น',
      'ส่งออกไฟล์พร้อมคู่มือประกอบ',
    ],
    volume: 'พื้นที่พิมพ์ในตัวอย่างนี้',
    label: 'ชิ้นส่วนที่เลือก',
    guide: 'คู่มือประกอบ',
    files: 'ไฟล์ STL พร้อมรหัส 4 ชิ้น',
    zip: 'ไฟล์ STL และคู่มือ PDF ใน ZIP เดียว',
  },
};
const ease = Easing.bezier(0.22, 0.75, 0.25, 1);
const clip = (frame, start, end, a, b) =>
  interpolate(frame, [start, end], [a, b], {
    easing: ease,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
const media = (name) => staticFile(name);
function Photo({ src, style }) {
  return <Img src={media(src)} style={{ position: 'absolute', ...style }} />;
}
function Scene({ locale, step, tone, children }) {
  const frame = useCurrentFrame();
  const copy = language[locale];
  return (
    <AbsoluteFill className={'scene ' + tone} lang={locale}>
      <header>
        <Img src={media('maliev-wordmark-black.svg')} />
        <span>MeshSplitter</span>
        <div className="meter" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <i key={i} style={{ background: i <= step ? 'currentColor' : undefined }} />
          ))}
        </div>
      </header>
      <h1 style={{ translate: `0 ${clip(frame, 0, 13, 8, 0)}px` }}>{copy.headline[step]}</h1>
      {children}
    </AbsoluteFill>
  );
}
function Cut({ locale }) {
  const f = useCurrentFrame();
  return (
    <Scene step={0} locale={locale} tone="lilac">
      <div className="stage hero-stage" style={{ scale: clip(f, 0, 95, 0.97, 1.04) }}>
        <OffthreadVideo
          muted
          src={media('trefoil-cycle.mp4')}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </div>
    </Scene>
  );
}
function SetVolume({ locale }) {
  const f = useCurrentFrame(),
    c = language[locale];
  return (
    <Scene step={1} locale={locale} tone="paper">
      <div className="model-window">
        <Photo
          src="source-mesh.webp"
          style={{ inset: '-9%', width: '118%', scale: clip(f, 0, 119, 1, 1.11) }}
        />
      </div>
      <div className="fact" style={{ translate: `${clip(f, 0, 18, 44, 0)}px 0` }}>
        <p>{c.volume}</p>
        <strong>
          135 × 245 × 200 <small>mm</small>
        </strong>
        <Img className="interface" src={media(`volume-${locale}.webp`)} />
      </div>
    </Scene>
  );
}
function Inspect({ locale }) {
  const f = useCurrentFrame(),
    c = language[locale];
  return (
    <Scene step={2} locale={locale} tone="ink">
      <div className="model-window inspect-model">
        <OffthreadVideo
          src={media('inspect-orbit.mp4')}
          muted
          style={{ width: '100%', height: '100%', objectFit: 'cover', scale: 1.18 }}
        />
        <Photo
          src="inspect-part.webp"
          style={{ inset: '-9%', width: '118%', opacity: clip(f, 52, 65, 0, 1) }}
        />
      </div>
      <div className="fact detail" style={{ translate: `${clip(f, 0, 17, 40, 0)}px 0` }}>
        <p>{c.label}</p>
        <strong>P03-X1Y0Z0-B1</strong>
        <Img
          className="interface parts"
          src={media(`parts-${locale}.webp`)}
          style={{ opacity: clip(f, 54, 75, 0, 1) }}
        />
      </div>
    </Scene>
  );
}
function Package({ locale }) {
  const f = useCurrentFrame(),
    c = language[locale];
  return (
    <Scene step={3} locale={locale} tone="peach">
      <div
        className="print-stack"
        style={{ translate: `0 ${clip(f, 0, 31, 64, 0)}px`, rotate: `${clip(f, 0, 115, -7, -3)}deg` }}
      >
        <Img src={media(`guide-${locale}.webp`)} />
      </div>
      <div className="export-copy">
        <p>{c.guide}</p>
        <h2>{c.zip}</h2>
        <div className="rule" />
        <strong>{c.files}</strong>
        <code>
          Trefoil-mesh-splitter-
          <br />
          package.zip
        </code>
      </div>
    </Scene>
  );
}
function Walkthrough({ locale }) {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ fontFamily: 'FilmSans, FilmThai, sans-serif', background: '#eae3f3' }}>
      <Sequence durationInFrames={4 * fps} name="Four-piece cut" premountFor={fps}>
        <Cut locale={locale} />
      </Sequence>
      <Sequence from={4 * fps} durationInFrames={5 * fps} name="Print volume" premountFor={fps}>
        <SetVolume locale={locale} />
      </Sequence>
      <Sequence from={9 * fps} durationInFrames={6 * fps} name="Isolate a part" premountFor={fps}>
        <Inspect locale={locale} />
      </Sequence>
      <Sequence from={15 * fps} durationInFrames={5 * fps} name="Assembly package" premountFor={fps}>
        <Package locale={locale} />
      </Sequence>
    </AbsoluteFill>
  );
}
const Root = () => (
  <>
    <Composition
      id="English"
      component={Walkthrough}
      durationInFrames={480}
      fps={24}
      width={1000}
      height={800}
      defaultProps={{ locale: 'en' }}
    />
    <Composition
      id="Thai"
      component={Walkthrough}
      durationInFrames={480}
      fps={24}
      width={1000}
      height={800}
      defaultProps={{ locale: 'th' }}
    />
  </>
);
registerRoot(Root);
