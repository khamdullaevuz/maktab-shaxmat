import { chooseMove } from './engine.js';

onmessage = ({ data }) => postMessage({ id: data.id, move: chooseMove(data.fen, data.level, data.fens) });
