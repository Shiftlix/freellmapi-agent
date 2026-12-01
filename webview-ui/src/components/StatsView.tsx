import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { TranslateFn } from '../i18n';
import type { TelemetrySummary } from '../types';
import { formatCompact, getPlatformColor } from '../utils/markdown';
import { RefreshIcon } from './Icons';

interface StatsViewProps {
  t: TranslateFn;
  telemetry: TelemetrySummary;
  onRefresh: () => void;
  onClearStats: () => void;
  onBack: () => void;
}

export function StatsView({
  t,
  telemetry,
  onRefresh,
  onClearStats,
  onBack
}: StatsViewProps) {
  const [showAllPools, setShowAllPools] = useState(false);

  const sb = telemetry.serverBudget;
  const pools = sb?.pools || [];
  const byPlatform = sb?.byPlatform || [];
  const totalUsed = sb?.monthlyUsedTokens || 0;

  const history = telemetry.history || [];
  const maxVal = Math.max(1, ...history.map((h) => h.totalTokens || 0));
  const W = 280;
  const H = 92;
  const padX = 10;
  const padTop = 10;
  const padBottom = 10;
  const usableW = W - padX * 2;
  const usableH = H - padTop - padBottom;

  const pts = history.map((h, i) => {
    const val = h.totalTokens || 0;
    const x =
      history.length === 1 ? W / 2 : padX + (i / (history.length - 1)) * usableW;
    const y = H - padBottom - (val / maxVal) * usableH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), h };
  });

  let lineD = '';
  let areaD = '';
  if (pts.length === 1) {
    lineD = `M ${padX} ${pts[0].y} L ${W - padX} ${pts[0].y}`;
    areaD = `${lineD} L ${W - padX} ${H - padBottom} L ${padX} ${H - padBottom} Z`;
  } else if (pts.length > 1) {
    lineD = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      lineD += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    areaD = `${lineD} L ${pts[pts.length - 1].x} ${H - padBottom} L ${pts[0].x} ${H - padBottom} Z`;
  }

  const midY = (padTop + usableH / 2).toFixed(1);

  const isFreeTier = sb?.source === 'free-tier' && sb.documentedMonthlyTokens > 0;
  const barSegments = isFreeTier
    ? pools
        .filter((p) => (p.budgetTokens || 0) > 0)
        .map((p, idx) => ({
          key: p.id,
          platform: p.platform,
          weight: p.budgetTokens,
          color: getPlatformColor(p.platform, idx),
          title: `${p.label}: ${formatCompact(p.remainingTokens ?? p.budgetTokens)} / ${formatCompact(p.budgetTokens)}`
        }))
    : byPlatform.length > 0
      ? byPlatform.map((p, idx) => ({
          key: p.platform,
          platform: p.platform,
          weight: Math.max(1, p.modelCount || 0, p.tokens > 0 ? 1 : 0),
          color: getPlatformColor(p.platform, idx),
          title: `${p.platform}: ${p.modelCount || 0} ${t('stats.modelsWord')} · ${formatCompact(p.tokens)} ${t('stats.usedLabel')}`
        }))
      : pools.map((p, idx) => ({
          key: p.id,
          platform: p.platform,
          weight: 1,
          color: getPlatformColor(p.platform, idx),
          title: p.label
        }));

  const barDenom = Math.max(
    1,
    barSegments.reduce((acc, s) => acc + s.weight, 0)
  );
  const visiblePools = showAllPools ? pools : pools.slice(0, 5);

  const modelEntries = Object.entries(telemetry.byModel || {}).sort(
    (a, b) => Number(b[1]) - Number(a[1])
  );
  const totalAll = Math.max(1, Number(telemetry.totalUsedTokens || 1));

  return (
    <div className="view-section">
      <div className="subview-header">
        <span className="telemetry-heading">{t('stats.title')}</span>
        <Button
          label={t('stats.back')}
          variant="secondary"
          size="sm"
          onClick={onBack}
        />
      </div>

      <div className="stats-scroll">
        <Card style={{ padding: 10 }}>
          <div className="stats-header-row">
            <span className="telemetry-heading">
              {isFreeTier ? t('stats.monthlyBudget') : t('stats.providersModels')}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="budget-totals">
                {!sb?.available
                  ? t('stats.disconnected')
                  : isFreeTier
                    ? t(
                        'stats.remainingUsed',
                        formatCompact(
                          Math.max(0, sb.documentedMonthlyTokens - totalUsed)
                        ),
                        formatCompact(totalUsed)
                      )
                    : t(
                        'stats.modelsUsedMonth',
                        sb.connectedModelCount || pools.length,
                        formatCompact(totalUsed)
                      )}
              </span>
              <IconButton
                label={t('stats.refreshTip')}
                variant="ghost"
                size="sm"
                icon={<RefreshIcon />}
                onClick={onRefresh}
              />
            </div>
          </div>

          <div className="budget-bar">
            {barSegments.map((seg) => (
              <div
                key={seg.key}
                className="budget-seg"
                title={seg.title}
                style={{
                  width: `${((seg.weight / barDenom) * 100).toFixed(2)}%`,
                  background: seg.color
                }}
              />
            ))}
          </div>

          {!isFreeTier && byPlatform.length > 0 && (
            <div className="provider-chips">
              {byPlatform.map((p, idx) => (
                <Badge
                  key={p.platform}
                  variant="neutral"
                  icon={
                    <span
                      className="budget-dot"
                      style={{ background: getPlatformColor(p.platform, idx) }}
                    />
                  }
                  label={`${p.platform} (${p.modelCount || 0})${p.tokens > 0 ? ` · ${formatCompact(p.tokens)}` : ''}`}
                />
              ))}
            </div>
          )}

          {pools.length > 5 && (
            <div style={{ marginBottom: 8 }}>
              <Button
                label={
                  showAllPools
                    ? t('stats.showLess')
                    : t('stats.showAll', pools.length)
                }
                variant="secondary"
                size="sm"
                onClick={() => setShowAllPools((v) => !v)}
              />
            </div>
          )}

          <div className="budget-list">
            {!sb?.available ? (
              <div style={{ fontSize: 11, opacity: 0.65 }}>
                {t('stats.noServer')}
              </div>
            ) : visiblePools.length === 0 ? (
              <div style={{ fontSize: 11, opacity: 0.65 }}>
                {t('stats.noModels')}
              </div>
            ) : (
              visiblePools.map((p, idx) => {
                const isWarn =
                  p.executionStatus === 'exhausted' || p.lowBalance;
                let rightText = p.platform;
                if (p.budgetTokens > 0) {
                  const rem =
                    p.remainingTokens !== null
                      ? p.remainingTokens
                      : p.budgetTokens;
                  rightText = `${formatCompact(rem)} / ${formatCompact(p.budgetTokens)}`;
                } else if (p.executionStatus === 'exhausted') {
                  rightText = t('stats.cooldown');
                } else if (p.contextLength) {
                  rightText = `${formatCompact(p.contextLength)} ctx · ${t('stats.ready')}`;
                }

                return (
                  <div key={p.id} className="budget-row">
                    <div className="budget-row-left">
                      <span
                        className="budget-dot"
                        style={{ background: getPlatformColor(p.platform, idx) }}
                      />
                      <span
                        className="budget-name"
                        title={`${p.label} (${p.platform})`}
                      >
                        {p.label}
                      </span>
                    </div>
                    <span className={`budget-val ${isWarn ? 'is-warn' : ''}`}>
                      {rightText}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card style={{ padding: 10 }}>
          <div className="stats-header-row" style={{ marginBottom: 8 }}>
            <span className="telemetry-heading">{t('stats.sessionTitle')}</span>
            <Button
              label={t('stats.reset')}
              variant="secondary"
              size="sm"
              onClick={onClearStats}
            />
          </div>
          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-label">{t('stats.tokens')}</div>
              <div className="stat-val">
                {Number(telemetry.totalUsedTokens || 0).toLocaleString()}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">{t('stats.inOut')}</div>
              <div className="stat-val">
                {telemetry.totalPromptTokens || 0} /{' '}
                {telemetry.totalCompletionTokens || 0}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">{t('stats.turns')}</div>
              <div className="stat-val">{history.length}</div>
            </div>
          </div>
        </Card>

        <Card style={{ padding: 10 }}>
          <div className="chart-header">
            <span>{t('stats.trendTitle')}</span>
            <span>
              {history.length === 0
                ? t('stats.zeroTurns')
                : `${history.length} ${
                    history.length === 1
                      ? t('stats.turnSingular')
                      : t('stats.turnPlural')
                  } · ${t('stats.max')} ${maxVal.toLocaleString()}`}
            </span>
          </div>
          {history.length === 0 ? (
            <div className="chart-empty">{t('stats.emptyChart')}</div>
          ) : (
            <svg
              className="chart-svg"
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="shadcnAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line
                x1={padX}
                y1={padTop}
                x2={W - padX}
                y2={padTop}
                stroke="rgba(128,128,128,0.18)"
                strokeDasharray="2 3"
              />
              <line
                x1={padX}
                y1={midY}
                x2={W - padX}
                y2={midY}
                stroke="rgba(128,128,128,0.18)"
                strokeDasharray="2 3"
              />
              <line
                x1={padX}
                y1={H - padBottom}
                x2={W - padX}
                y2={H - padBottom}
                stroke="rgba(128,128,128,0.24)"
              />
              <path d={areaD} fill="url(#shadcnAreaGrad)" />
              <path
                d={lineD}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {pts.map((p) => (
                <circle
                  key={p.h.id}
                  cx={p.x}
                  cy={p.y}
                  r="3.2"
                  fill="#3b82f6"
                  stroke="var(--vscode-editor-background)"
                  strokeWidth="1.5"
                >
                  <title>{`${p.h.resolvedModel} · ${p.h.totalTokens} ${t('chat.tokensWord')} · ${p.h.durationMs} ms`}</title>
                </circle>
              ))}
            </svg>
          )}
        </Card>

        <Card style={{ padding: 10 }}>
          <div className="telemetry-heading" style={{ marginBottom: 8 }}>
            {t('stats.usageByModel')}
          </div>
          <div className="models-list">
            {modelEntries.length === 0 ? (
              <div style={{ fontSize: 11, opacity: 0.6 }}>
                {t('stats.noDataYet')}
              </div>
            ) : (
              modelEntries.map(([modelName, tok]) => {
                const pct = Math.max(
                  4,
                  Math.round((Number(tok) / totalAll) * 100)
                );
                return (
                  <div key={modelName} className="model-row">
                    <div className="model-row-top">
                      <span className="model-row-name">{modelName}</span>
                      <span>
                        {Number(tok).toLocaleString()} {t('chat.tokensWord')}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}