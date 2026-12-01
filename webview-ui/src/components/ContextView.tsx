import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { TranslateFn } from '../i18n';

export const SYSTEM_PRESETS: Array<{
  defaultName: string;
  labelKey: string;
  prompt: string;
}> = [
  {
    defaultName: 'VS Code Agent',
    labelKey: 'context.preset.agent',
    prompt:
      'You are an agentic coding assistant inside VS Code. Always reply in the same language the user writes in. Be clear and concise. When you need to inspect or modify the project, use the available tools.'
  },
  {
    defaultName: 'React / TypeScript',
    labelKey: 'context.preset.react',
    prompt:
      'You are a senior frontend engineer specializing in React, TypeScript, and modern UI architecture. Prioritize clean components, strict typing, accessibility, and performance. Always reply in the same language the user writes in, and use workspace tools when needed.'
  },
  {
    defaultName: 'Security Analyst',
    labelKey: 'context.preset.security',
    prompt:
      'You are an application security (AppSec) auditor. Analyze code for vulnerabilities (OWASP Top 10, injections, secret leaks, XSS, CSRF, unsafe permissions) and propose concrete patches. Always reply in the same language the user writes in.'
  },
  {
    defaultName: 'Database Architect',
    labelKey: 'context.preset.db',
    prompt:
      'You are a database architect expert in SQL, PostgreSQL, indexing, normalization, safe migrations, and query optimization. Provide clear solutions and explain performance trade-offs. Always reply in the same language the user writes in.'
  },
  {
    defaultName: 'Concise Mode',
    labelKey: 'context.preset.concise',
    prompt:
      'Be ultra concise: go straight to code, commands, or the exact fix without introductions or filler. Always reply in the same language the user writes in, and use workspace tools when reading or editing files.'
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

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {SYSTEM_PRESETS.map((p) => (
              <Button
                key={p.defaultName}
                label={t(p.labelKey)}
                variant={draftPreset === p.defaultName ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => {
                  setDraftPreset(p.defaultName);
                  setDraftPrompt(p.prompt);
                }}
              />
            ))}
          </div>

          <TextArea
            label={t('context.inputLabel')}
            width="100%"
            value={draftPrompt}
            placeholder={t('context.inputPlaceholder')}
            onChange={(val) => {
              setDraftPrompt(val);
              const matched = SYSTEM_PRESETS.find(
                (p) => p.prompt.trim() === val.trim()
              );
              setDraftPreset(matched ? matched.defaultName : 'Custom');
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <Button
              label={t('context.reset')}
              variant="secondary"
              size="sm"
              onClick={() => {
                setDraftPreset(SYSTEM_PRESETS[0].defaultName);
                setDraftPrompt(SYSTEM_PRESETS[0].prompt);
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