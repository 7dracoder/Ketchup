import { useEffect, useState } from 'react';

export function RivalRadio({ line }: { line: string }) {
  const [voice, setVoice] = useState(false);
  const speech = window.speechSynthesis;
  useEffect(() => {
    if (!voice || !speech || !line) return;
    const utterance = new SpeechSynthesisUtterance(line);
    utterance.lang = 'en-US';
    speech.speak(utterance);
    return () => speech.cancel();
  }, [line, speech, voice]);
  return <section className="rival-radio" aria-label="Rival commentary">
    <strong>Rival</strong>
    <span role="status">{line}</span>
    {speech && <button className="btn btn-sm" type="button" aria-label="Rival voice" aria-pressed={voice}
      onClick={() => setVoice(!voice)}>{voice ? 'Voice on' : 'Voice off'}</button>}
  </section>;
}
