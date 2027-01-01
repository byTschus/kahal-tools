import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { tr } from '../lib/i18n';

/** Minimaler Wrapper um die YouTube IFrame Player API */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<any> | null = null;
function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(window.YT);
      };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

export interface PlayerHandle {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(sec: number, play?: boolean): void;
  pause(): void;
}

interface PlayerProps {
  videoId: string;
  onReady?: (duration: number) => void;
  onTime?: (sec: number) => void;
}

/** Videos der öffentlichen Demo gibt es nicht wirklich (siehe providers/streaming/demo.ts auf dem Server) */
export const YouTubePlayer = forwardRef<PlayerHandle, PlayerProps>(function YouTubePlayer(props, ref) {
  return props.videoId.startsWith('demo-') ? <DemoPlayer ref={ref} {...props} /> : <RealPlayer ref={ref} {...props} />;
});

const DEMO_SECONDS = 75 * 60;

/** Platzhalter mit laufender Zeit, damit sich der Ausschnitt trotzdem wählen lässt */
const DemoPlayer = forwardRef<PlayerHandle, PlayerProps>(function DemoPlayer({ onReady, onTime }, ref) {
  const time = useRef(0);
  const [playing, setPlaying] = useState(false);
  const callbacks = useRef({ onReady, onTime });
  callbacks.current = { onReady, onTime };
  const seek = (sec: number) => {
    time.current = Math.max(0, Math.min(DEMO_SECONDS, sec));
    callbacks.current.onTime?.(time.current);
  };
  useImperativeHandle(ref, () => ({
    getCurrentTime: () => time.current,
    getDuration: () => DEMO_SECONDS,
    seekTo: (sec, play) => {
      seek(sec);
      if (play) setPlaying(true);
    },
    pause: () => setPlaying(false),
  }));
  useEffect(() => callbacks.current.onReady?.(DEMO_SECONDS), []);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => seek(time.current + 0.25), 250);
    return () => clearInterval(timer);
  }, [playing]);
  return (
    <div className="video-wrap demo-player">
      <button type="button" className="btn" onClick={() => setPlaying(!playing)}>
        {playing ? tr('Pause') : tr('Abspielen')}
      </button>
      <small>{tr('In der Demo gibt es kein Video, nur die laufende Zeit.')}</small>
    </div>
  );
});

const RealPlayer = forwardRef<PlayerHandle, PlayerProps>(
  function RealPlayer({ videoId, onReady, onTime }, ref) {
    const host = useRef<HTMLDivElement>(null);
    const player = useRef<any>(null);
    const callbacks = useRef({ onReady, onTime });
    callbacks.current = { onReady, onTime };

    useImperativeHandle(ref, () => ({
      getCurrentTime: () => player.current?.getCurrentTime?.() ?? 0,
      getDuration: () => player.current?.getDuration?.() ?? 0,
      seekTo: (sec, play) => {
        player.current?.seekTo?.(sec, true);
        if (play) player.current?.playVideo?.();
      },
      pause: () => player.current?.pauseVideo?.(),
    }));

    useEffect(() => {
      let cancelled = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      void loadApi().then((YT) => {
        if (cancelled || !host.current) return;
        const el = document.createElement('div');
        host.current.innerHTML = '';
        host.current.appendChild(el);
        player.current = new YT.Player(el, {
          videoId,
          playerVars: { rel: 0, modestbranding: 1 },
          events: {
            onReady: (e: any) => callbacks.current.onReady?.(e.target.getDuration()),
          },
        });
        timer = setInterval(() => {
          const t = player.current?.getCurrentTime?.();
          if (typeof t === 'number') callbacks.current.onTime?.(t);
        }, 250);
      });
      return () => {
        cancelled = true;
        if (timer) clearInterval(timer);
        player.current?.destroy?.();
        player.current = null;
      };
    }, [videoId]);

    return <div className="video-wrap" ref={host} />;
  },
);
