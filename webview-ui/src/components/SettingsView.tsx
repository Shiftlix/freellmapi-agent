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
  detectHint: string;
  onAutoDetect: () => void;
  onSave: (
    baseUrl: string,
    apiKey: string,
    dashboardToken: string,
    language: string
  ) => void;
  onBack: () => void;
}

export function SettingsView({
  t,
  baseUrl,
  apiKey,
  dashboardToken,
  language,
  detectHint,
  onAutoDetect,
  onSave,
  onBack
}: SettingsViewProps) {
  const [url, setUrl] = useState(baseUrl);
  const [key, setKey] = useState(apiKey);
  const [dash, setDash] = useState(dashboardToken);
  const [lang, setLang] = useState(language || 'auto');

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
              onClick={() => onSave(url, key, dash, lang)}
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