/**
 * The Terminal's command history, shell style: Up walks back through the commands run, Down walks
 * forward, and walking past the newest one brings back the line that was being typed.
 */
export class CommandHistory {
  readonly #entries: string[] = [];
  readonly #max: number;
  /** Index of the entry on screen; `entries.length` means the line being typed. */
  #cursor = 0;
  #draft = '';

  constructor(max = 100) {
    this.#max = max;
  }

  /** Oldest first. */
  get entries(): readonly string[] {
    return this.#entries;
  }

  /**
   * Records a command that ran and goes back to a fresh line. Blank lines and a repeat of the
   * last command are not recorded; the oldest entries go once there are more than `max`.
   */
  push(command: string): void {
    const line = command.trim();
    if (line !== '' && this.#entries.at(-1) !== line) {
      this.#entries.push(line);
      if (this.#entries.length > this.#max)
        this.#entries.splice(0, this.#entries.length - this.#max);
    }
    this.reset();
  }

  /**
   * The previous command, or null at the oldest. `current` is the line on screen: leaving the
   * line being typed keeps it, so `forward` can bring it back.
   */
  back(current: string): string | null {
    if (this.#cursor === 0) return null;
    if (this.#cursor === this.#entries.length) this.#draft = current;
    this.#cursor--;
    return this.#entries[this.#cursor] ?? null;
  }

  /** The next command, the line being typed after the newest, or null when already there. */
  forward(): string | null {
    if (this.#cursor >= this.#entries.length) return null;
    this.#cursor++;
    return this.#cursor === this.#entries.length
      ? this.#draft
      : (this.#entries[this.#cursor] ?? null);
  }

  /** Back to a fresh line, without forgetting any command. */
  reset(): void {
    this.#cursor = this.#entries.length;
    this.#draft = '';
  }
}
