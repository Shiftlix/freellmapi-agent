import type { ModelFamily } from '../types';

export function SidebarIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </svg>
  );
}

export function DotsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="5" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="12" cy="19" r="1.7" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function PaperclipIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

export function ArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

export function StopIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

export function CopyIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="14" height="14" x="8" y="8" rx="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

export function ContextRoleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
      <path d="M19 3v4" />
      <path d="M21 5h-4" />
    </svg>
  );
}

export function ModelLogo({
  family,
  size = 13
}: {
  family?: ModelFamily | string;
  size?: number;
}) {
  switch (family) {
    case 'google':
      // Estrella Gemini
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="#60a5fa">
          <path d="M12 2c.7 4.6 2.6 7.4 7.5 9.5l2.5.5-2.5.5C14.6 14.6 12.7 17.4 12 22c-.7-4.6-2.6-7.4-7.5-9.5L2 12l2.5-.5C9.4 9.4 11.3 6.6 12 2Z" />
        </svg>
      );
    case 'qwen':
      // Hexágono / prisma Qwen
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#818cf8" strokeWidth="2.1" strokeLinejoin="round">
          <polygon points="12 2 20.5 7 20.5 17 12 22 3.5 17 3.5 7" />
          <circle cx="12" cy="12" r="3.2" fill="#818cf8" stroke="none" />
        </svg>
      );
    case 'anthropic':
      // Destello Claude
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#e08b67" strokeWidth="2.1" strokeLinecap="round">
          <path d="M12 3v18" />
          <path d="m4.2 7.5 15.6 9" />
          <path d="m19.8 7.5-15.6 9" />
        </svg>
      );
    case 'openai':
      // Nodo hexagonal OpenAI
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 10 3.5-2 3.5 2v4l-3.5 2-3.5-2z" />
        </svg>
      );
    case 'deepseek':
      // Onda DeepSeek
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 14c3-5 6-5 9 0s6 5 9 0" />
          <path d="M6 9c2.5-3.5 5-3.5 7.5 0" />
        </svg>
      );
    case 'meta':
      // Infinito Meta / Llama
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18.18 8c-2.36 0-4.18 2.13-6.18 4-2-1.87-3.82-4-6.18-4A3.82 3.82 0 0 0 2 11.82 3.82 3.82 0 0 0 5.82 16c2.36 0 4.18-2.13 6.18-4 2 1.87 3.82 4 6.18 4A3.82 3.82 0 0 0 22 11.82 3.82 3.82 0 0 0 18.18 8Z" />
        </svg>
      );
    case 'mistral':
      // Bloques M Mistral
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="#fb923c">
          <rect x="3" y="4" width="4" height="4" />
          <rect x="17" y="4" width="4" height="4" />
          <rect x="3" y="9" width="8" height="4" />
          <rect x="13" y="9" width="8" height="4" />
          <rect x="3" y="14" width="18" height="4" />
        </svg>
      );
    case 'zhipu':
      // Diamante GLM
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#22d3ee" strokeWidth="2.1" strokeLinejoin="round">
          <path d="M12 3 21 12 12 21 3 12Z" />
          <path d="M8 10h8l-8 4h8" />
        </svg>
      );
    case 'xai':
      // Marca X / Grok
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <path d="M4 4l16 16" />
          <path d="M20 4 4 20" />
        </svg>
      );
    case 'cohere':
      // Cápsulas Cohere
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="#2dd4bf">
          <circle cx="9" cy="9" r="4" />
          <circle cx="15.5" cy="15.5" r="4.5" fillOpacity="0.7" />
        </svg>
      );
    case 'fusion':
      // Fusión multi-modelo
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#c084fc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="12" r="5" />
          <circle cx="15" cy="12" r="5" />
        </svg>
      );
    case 'auto':
      // Enrutamiento dinámico
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3" />
        </svg>
      );
  }
}