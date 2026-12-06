import app from './app';
import { logger } from './lib/logger';
import { pool } from '@workspace/db';
import { startManagedServer } from './lib/server-lifecycle';
import { startAlertWorker } from './lib/glyph-alerts';
import { startLabelImportWorker } from './lib/gmail-label-worker';
import { observeRuntimeWarnings } from './lib/runtime-warnings';
import { startCalendarConfirmationWorker } from './lib/calendar-confirmations';
import { startSequenceWorker } from './lib/sequence-worker';
import { startIndividualReviewNotificationWorker } from './lib/individual-sequence-notifications';
import { startSlackAlertWorker } from './lib/slack-alert-worker';
import { startSalesforceWorker } from './lib/salesforce-worker';
import { startSalesforceCrmWorker } from './lib/salesforce-crm-worker';
import { startCalendarSalesforceConversionWorker } from './lib/calendar-salesforce-conversions';
import { startCompanyResearchWorker } from './lib/company-research-worker';

const rawPort = process.env['PORT'];

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

let stopAlerts = () => {};
let stopImports = () => {};
let stopConfirmations = () => {};
let stopSequences = () => {};
let stopSlack = () => {};
let stopSalesforce = () => {};
let stopSalesforceCrm = () => {};
let stopCalendarSalesforceConversions = () => {};
let stopIndividualNotifications = () => {};
let stopCompanyResearch = () => {};
const stopWarnings = observeRuntimeWarnings(logger);
const { server } = startManagedServer({
  app,
  port,
  logger,
  closeDependencies: async () => {
    stopAlerts();
    stopImports();
    stopConfirmations();
    stopSequences();
    stopIndividualNotifications();
    stopSlack();
    stopSalesforce();
    stopSalesforceCrm();
    stopCalendarSalesforceConversions();
    stopCompanyResearch();
    stopWarnings();
    await pool.end();
  },
});
server.once('listening', () => {
  stopAlerts = startAlertWorker();
  stopImports = startLabelImportWorker();
  stopConfirmations = startCalendarConfirmationWorker();
  stopSequences = startSequenceWorker();
  stopIndividualNotifications = startIndividualReviewNotificationWorker();
  stopSlack = startSlackAlertWorker();
  stopSalesforce = startSalesforceWorker();
  stopSalesforceCrm = startSalesforceCrmWorker();
  stopCalendarSalesforceConversions = startCalendarSalesforceConversionWorker();
  stopCompanyResearch = startCompanyResearchWorker();
});
