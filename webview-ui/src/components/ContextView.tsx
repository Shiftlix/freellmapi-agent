import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { TranslateFn } from '../i18n';

export const SYSTEM_PRESETS: Array<{
  defaultName: string;
  labelKey: string;
  promptKey: string;
}> = [
  {
    defaultName: 'General',
    labelKey: 'context.preset.general',
    promptKey: 'context.prompt.general'
  },
  {
    defaultName: 'Concise',
    labelKey: 'context.preset.concise',
    promptKey: 'context.prompt.concise'
  },
  {
    defaultName: 'Frontend',
    labelKey: 'context.preset.frontend',
    promptKey: 'context.prompt.frontend'
  },
  {
    defaultName: 'Backend',
    labelKey: 'context.preset.backend',
    promptKey: 'context.prompt.backend'
  },
  {
    defaultName: 'Full-Stack',
    labelKey: 'context.preset.fullstack',
    promptKey: 'context.prompt.fullstack'
  },
  {
    defaultName: 'SQL / DB',
    labelKey: 'context.preset.db',
    promptKey: 'context.prompt.db'
  },
  {
    defaultName: 'Security',
    labelKey: 'context.preset.security',
    promptKey: 'context.prompt.security'
  },
  {
    defaultName: 'Debug',
    labelKey: 'context.preset.debug',
    promptKey: 'context.prompt.debug'
  },
  {
    defaultName: 'Reviewer',
    labelKey: 'context.preset.reviewer',
    promptKey: 'context.prompt.reviewer'
  },
  {
    defaultName: 'Testing',
    labelKey: 'context.preset.testing',
    promptKey: 'context.prompt.testing'
  },
  {
    defaultName: 'Refactor',
    labelKey: 'context.preset.refactor',
    promptKey: 'context.prompt.refactor'
  },
  {
    defaultName: 'Performance',
    labelKey: 'context.preset.performance',
    promptKey: 'context.prompt.performance'
  },
  {
    defaultName: 'DevOps',
    labelKey: 'context.preset.devops',
    promptKey: 'context.prompt.devops'
  }
];

interface ContextViewProps {
  t: TranslateFn;
  systemPrompt: string;
  presetName: string;
  onSave: (prompt: string, presetName: string) => void;
  onBack: () => void;
}

export function ContextView({
  t,
  systemPrompt,
  presetName,
  onSave,
  onBack
}: ContextViewProps) {
  const [draftPrompt, setDraftPrompt] = useState(systemPrompt);
  const [draftPreset, setDraftPreset] = useState(presetName);

  useEffect(() => {
    setDraftPrompt(systemPrompt);
  }, [systemPrompt]);

  useEffect(() => {
    setDraftPreset(presetName);
  }, [presetName]);

  return (
    <div className="view-section">
      <div className="subview-header">
        <span className="telemetry-heading">{t('context.title')}</span>
        <Button
          label={t('context.back')}
          variant="secondary"
          size="sm"
          onClick={onBack}
        />
      </div>

      <Card style={{ padding: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 11.5, opacity: 0.78, lineHeight: 1.4 }}>
            {t('context.description')}
          </div>

          <div className="role-pills-grid">
            {SYSTEM_PRESETS.map((p) => (
              <button
                key={p.defaultName}
                type="button"
                className={`role-pill-btn ${
                  draftPreset === p.defaultName ? 'is-active' : ''
                }`}
                onClick={() => {
                  setDraftPreset(p.defaultName);
                  setDraftPrompt(t(p.promptKey));
                }}
              >
                {t(p.labelKey)}
              </button>
            ))}
          </div>

          <div className="prompt-textarea-tall">
            <TextArea
              label={t('context.inputLabel')}
              width="100%"
              value={draftPrompt}
              placeholder={t('context.inputPlaceholder')}
              onChange={(val) => {
                setDraftPrompt(val);
                const matched = SYSTEM_PRESETS.find(
                  (p) => t(p.promptKey).trim() === val.trim()
                );
                setDraftPreset(matched ? matched.defaultName : 'Custom');
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <Button
              label={t('context.reset')}
              variant="secondary"
              size="sm"
              onClick={() => {
                setDraftPreset(SYSTEM_PRESETS[0].defaultName);
                setDraftPrompt(t(SYSTEM_PRESETS[0].promptKey));
              }}
            />
            <Button
              label={t('context.save')}
              variant="primary"
              size="sm"
              onClick={() => onSave(draftPrompt, draftPreset)}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}