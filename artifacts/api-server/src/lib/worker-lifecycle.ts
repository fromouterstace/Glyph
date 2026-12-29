import { startAlertWorker } from './glyph-alerts';
import { startLabelImportWorker } from './gmail-label-worker';
import { startCalendarConfirmationWorker } from './calendar-confirmations';
import { startSequenceWorker } from './sequence-worker';
import { startIndividualReviewNotificationWorker } from './individual-sequence-notifications';
import { startSlackAlertWorker } from './slack-alert-worker';
import { startDiscordAlertWorker } from './discord-alert-worker';
import { startSalesforceWorker } from './salesforce-worker';
import { startSalesforceCrmWorker } from './salesforce-crm-worker';
import { startCalendarSalesforceConversionWorker } from './calendar-salesforce-conversions';
import { startCompanyResearchWorker } from './company-research-worker';
import { startDatabaseChangeWorker } from './database-change-worker';

export const productionWorkerNames = [
  'alerts',
  'label-import',
  'calendar-confirmations',
  'sequences',
  'individual-review-notifications',
  'slack-alerts',
  'discord-alerts',
  'salesforce-activity',
  'salesforce-crm',
  'calendar-salesforce-conversions',
  'company-research',
  'database-changes',
] as const;

export type ProductionWorkerName = (typeof productionWorkerNames)[number];
export type WorkerStop = () => void;
export type WorkerStart = () => WorkerStop;

export type WorkerRegistration = {
  name: string;
  start: WorkerStart;
};

const productionStarts: Record<ProductionWorkerName, WorkerStart> = {
  alerts: startAlertWorker,
  'label-import': startLabelImportWorker,
  'calendar-confirmations': startCalendarConfirmationWorker,
  sequences: startSequenceWorker,
  'individual-review-notifications': startIndividualReviewNotificationWorker,
  'slack-alerts': startSlackAlertWorker,
  'discord-alerts': startDiscordAlertWorker,
  'salesforce-activity': startSalesforceWorker,
  'salesforce-crm': startSalesforceCrmWorker,
  'calendar-salesforce-conversions': startCalendarSalesforceConversionWorker,
  'company-research': startCompanyResearchWorker,
  'database-changes': () => startDatabaseChangeWorker(),
};

export function createWorkerLifecycle(
  registrations: readonly WorkerRegistration[],
) {
  let state: 'new' | 'running' | 'stopped' = 'new';
  const stops: WorkerStop[] = [];

  const stopStarted = () => {
    const errors: unknown[] = [];
    for (const stop of stops.splice(0)) {
      try {
        stop();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length)
      throw new AggregateError(errors, 'One or more workers failed to stop.');
  };

  return {
    start() {
      if (state !== 'new') return false;
      state = 'running';
      try {
        for (const registration of registrations)
          stops.push(registration.start());
      } catch (error) {
        state = 'stopped';
        try {
          stopStarted();
        } catch (stopError) {
          throw new AggregateError(
            [error, stopError],
            'Worker startup and rollback both failed.',
            { cause: stopError },
          );
        }
        throw error;
      }
      return true;
    },
    stop() {
      if (state === 'stopped') return false;
      state = 'stopped';
      stopStarted();
      return true;
    },
  };
}

export function createProductionWorkerLifecycle(
  overrides: Partial<Record<ProductionWorkerName, WorkerStart>> = {},
) {
  return createWorkerLifecycle(
    productionWorkerNames.map((name) => ({
      name,
      start: overrides[name] ?? productionStarts[name],
    })),
  );
}
