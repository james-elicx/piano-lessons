import { PianoAudio } from "./piano-audio";

let audio: PianoAudio | null = null;

/** One piano for the whole app, so moving between pieces keeps the loaded samples. Browser only. */
export const appAudio = () => (audio ??= new PianoAudio());
