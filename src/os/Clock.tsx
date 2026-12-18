import { useEffect, useState } from 'preact/hooks';
import { ui } from '../content/ui-strings';

// English only, so the locale is fixed; the time zone is the visitor's.
const dateFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

/** Milliseconds until the next minute starts, plus a little slack. */
const untilNextMinute = () => 60_000 - (Date.now() % 60_000) + 50;

/** The menu bar clock: "Sun Nov 29  9:17 PM". It ticks once a minute, on the minute. */
export function Clock({ compact }: { compact: boolean }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, untilNextMinute());
    };
    timer = setTimeout(tick, untilNextMinute());
    return () => clearTimeout(timer);
  }, []);

  return (
    <time class="lh-clock" dateTime={now.toISOString()}>
      <span class="lh-sr-only">{ui.desktop.clock}: </span>
      {!compact && <span class="lh-clock__date">{dateFormat.format(now)}</span>}
      <span class="lh-clock__time">{timeFormat.format(now)}</span>
    </time>
  );
}
