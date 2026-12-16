import { setTheme, useTheme } from '../theme';
import { Icon } from './Icon';

/** One tap flips between light and dark (Settings also offers "follow the system"). */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const { mode } = useTheme();
  const next = mode === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className={`icon-btn theme-toggle ${className}`}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTheme(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
    >
      <span className="theme-icon" key={mode}>
        <Icon name={mode === 'dark' ? 'moon' : 'today'} />
      </span>
    </button>
  );
}
