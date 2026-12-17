import './styles.css';
import { ChromaRiftEngine } from './game/engine';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
if (!canvas) {
  throw new Error('Missing #game-canvas element');
}

const engine = new ChromaRiftEngine(canvas);
engine.start();
