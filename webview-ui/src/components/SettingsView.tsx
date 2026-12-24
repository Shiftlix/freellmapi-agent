import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { AVAILABLE_LOCALES, type TranslateFn } from '../i18n';

interface SettingsViewProps {
  t: TranslateFn;
  baseUrl: string;
  apiKey: string;
  dashboardToken: string;
  language: string;
  maxToolIterations: number;
  detectHint: string;
  onAutoDetect: () => void;
  onSave: (
    baseUrl: string,
    apiKey: string,
    dashboardToken: string,
    language: string,
    maxToolIterations: number
  ) => void;
  onBack: () => void;
}

export function SettingsView({
  t,
  baseUrl,
  apiKey,
  dashboardToken,
  language,
  maxToolIterations,
  detectHint,
  onAutoDetect,
  onSave,
  onBack
}: SettingsViewProps) {
  const [url, setUrl] = useState(baseUrl);
  const [key, setKey] = useState(apiKey);
  const [dash, setDash] = useState(dashboardToken);
  const [lang, setLang] = useState(language || 'auto');
  const [iters, setIters] = useState(maxToolIterations || 25);

  useEffect(() => {
    setUrl(baseUrl);
  }, [baseUrl]);

  useEffect(() => {
    setKey(apiKey);
  }, [apiKey]);

  useEffect(() => {
    setDash(dashboardToken);
  }, [dashboardToken]);

  useEffect(() => {
    setLang(language || 'auto');
  }, [language]);

  useEffect(() => {
    setIters(maxToolIterations || 25);
  }, [maxToolIterations]);

  const languageOptions = [
    { value: 'auto', label: t('settings.languageAuto') },
    ...AVAILABLE_LOCALES.map((loc) => ({ value: loc.code, label: loc.name }))
  ];

  return (
    <div className="view-section">
      <div className="subview-header">
        <span className="telemetry-heading">{t('settings.title')}</span>
        <Button
          label={t('settings.back')}
          variant="secondary"
          size="sm"
          onClick={onBack}
        />
      </div>

      <Card style={{ padding: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <TextInput
            label={t('settings.baseUrlLabel')}
            width="100%"
            value={url}
            onChange={(val) => setUrl(val)}
            placeholder="http://127.0.0.1:31415/v1"
          />

          <TextInput
            type="password"
            label={t('settings.apiKeyLabel')}
            width="100%"
            value={key}
            onChange={(val) => setKey(val)}
            placeholder="freellmapi-..."
          />

          <TextInput
            type="password"
            label={t('settings.dashboardTokenLabel')}
            width="100%"
            value={dash}
            onChange={(val) => setDash(val)}
            placeholder={t('settings.dashboardTokenPlaceholder')}
          />

          <Selector
            label={t('settings.languageLabel')}
            width="100%"
            size="sm"
            options={languageOptions}
            value={lang}
            onChange={(val) => setLang(val)}
          />

          <TextInput
            label={t('settings.iterationsLabel')}
            type="text"
            width="100%"
            value={iters.toString()}
            onChange={(val) => setIters(Number(val.replace(/[^0-9]/g, '')) || 1)}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              marginTop: 4
            }}
          >
            <Button
              label={t('settings.autoDetect')}
              variant="secondary"
              size="sm"
              onClick={onAutoDetect}
            />
            <Button
              label={t('settings.save')}
              variant="primary"
              size="sm"
              onClick={() => onSave(url, key, dash, lang, iters)}
            />
          </div>

          <div className="settings-hint">
            {detectHint || t('settings.defaultHint')}
          </div>
        </div>
      </Card>
    </div>
  );
}