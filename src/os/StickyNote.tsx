import { X } from 'lucide-preact';
import { ui } from '../content/ui-strings';
import { useOS } from './context';

const TITLE_ID = 'lh-note-title';

/** The welcome note stuck to the desktop. The Help menu brings it back after it is dismissed. */
export function StickyNote() {
  const { noteVisible } = useOS();
  if (!noteVisible.value) return null;
  const text = ui.desktop.welcome;
  return (
    <aside class="lh-note" aria-labelledby={TITLE_ID}>
      <button
        type="button"
        class="lh-note__close"
        aria-label={text.dismiss}
        onClick={() => {
          noteVisible.value = false;
        }}
      >
        <X aria-hidden="true" />
      </button>
      <h2 id={TITLE_ID} class="lh-note__title">
        {text.title}
      </h2>
      {text.body.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p class="lh-note__sign">{text.sign}</p>
    </aside>
  );
}
