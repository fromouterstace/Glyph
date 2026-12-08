import { useUser } from '@clerk/react';
import { Send, Save, Loader2, CalendarDays } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { ComposerBody } from '@/components/composer-body';
import { ComposerRecipients } from './composer-recipients';
import {
  ComposerDeliveryNotice,
  ComposerDeliveryWarning,
} from './composer-delivery';
import { EmailAttachments } from '@/components/email-attachments';
import { Switch } from '@/components/ui/switch';
import { Caveat } from '@/components/bits';
import { SalesforceFieldInsert } from '@/components/salesforce-field-insert';
import {
  useComposeSession,
  type ComposeDialogProps,
} from '@/hooks/use-compose-session';
import { ComposeReview, ComposerRow } from '@/components/composer-review';
import {
  CalendarPanel,
  type CalendarBookingInsertion,
} from '@/components/calendar-availability';

export type { ComposeDialogProps } from '@/hooks/use-compose-session';

function CalendarAvailabilityInComposer({
  open,
  onInsert,
}: {
  open: boolean;
  onInsert: (insertion: CalendarBookingInsertion) => void;
}) {
  if (!open) return null;
  return (
    <div className="mt-3">
      <CalendarPanel onInsert={onInsert} />
    </div>
  );
}
export function ComposeDialog(props: ComposeDialogProps) {
  const { user, isLoaded } = useUser();
  if (!props.open) return null;
  const senderName =
    isLoaded && user
      ? user.fullName?.trim() ||
        [user.firstName, user.lastName].filter(Boolean).join(' ').trim()
      : '';
  // A new session resets on reopen/identity change, not on query refreshes.
  return (
    <ComposeSession
      key={`${isLoaded ? (user?.id ?? 'signed-out') : 'loading'}:${props.message?.id ?? 'new'}`}
      {...props}
      senderName={senderName}
      senderLoaded={isLoaded}
    />
  );
}
function ComposeSession(
  props: ComposeDialogProps & { senderName: string; senderLoaded: boolean },
) {
  const { open, onOpenChange, senderName, senderLoaded } = props;
  const {
    context,
    form,
    setForm,
    set,
    recipients,
    changeRecipients,
    confirm,
    setConfirm,
    err,
    files,
    changeFiles,
    setUploading,
    setErr,
    setFieldPending,
    calendarOpen,
    setCalendarOpen,
    calendarInsertion,
    setCalendarInsertion,
    fields,
    deliveryIssue,
    recheckSettings,
    mutating,
    uploading,
    valid,
    busy,
    create,
    update,
    send,
    saveOnly,
    saveThenConfirm,
    doSend,
  } = useComposeSession(props);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!mutating) onOpenChange(value);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-2xl gap-0 overflow-y-auto rounded-md border-border bg-card p-0">
          <DialogHeader className="border-b border-border bg-background/60 px-5 py-4 text-left">
            <DialogTitle className="font-display text-xl font-bold">
              {context.title}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Send one shared message to multiple To, Cc and Bcc recipients.
              Separate addresses with commas or semicolons. Shared pixel loads
              and clicks cannot identify which recipient engaged.
            </DialogDescription>
          </DialogHeader>
          <ComposerDeliveryNotice
            issue={deliveryIssue}
            recheck={() => {
              void recheckSettings();
            }}
          />
          <div className="divide-y divide-border">
            <ComposerRecipients
              value={recipients}
              onChange={changeRecipients}
            />
            <ComposerRow label="Sender">
              <Input
                data-testid="input-sender-name"
                aria-label="Sender name"
                value={senderName}
                readOnly
                placeholder={
                  senderLoaded
                    ? 'No sender name in your account profile'
                    : 'Loading your account name…'
                }
                className="border-0 bg-transparent shadow-none focus-visible:ring-0"
              />
            </ComposerRow>
            <ComposerRow label="Subject">
              <Input
                data-testid="input-subject"
                {...fields.subjectTrack}
                value={form.subject}
                readOnly={context.reply}
                onChange={(e) => set('subject', e.target.value)}
                placeholder="Subject"
                className="border-0 bg-transparent font-medium shadow-none focus-visible:ring-0"
                maxLength={200}
              />
            </ComposerRow>
            <div className="flex flex-wrap items-start gap-2 px-5 py-3">
              <button
                type="button"
                aria-expanded={calendarOpen}
                onClick={() => setCalendarOpen((value) => !value)}
                className="inline-flex items-center gap-2 rounded-sm border border-border px-3 py-2 text-xs font-medium hover:border-foreground/40"
                data-testid="button-share-availability"
              >
                <CalendarDays className="size-4" />
                {calendarOpen ? 'Hide availability' : 'Share availability'}
              </button>
              <div className="min-w-0 flex-1">
                <SalesforceFieldInsert
                  mode="record"
                  source={fields.source}
                  onSourceChange={fields.setSource}
                  onPendingChange={setFieldPending}
                  disabled={mutating || uploading}
                  targets={fields.targets}
                  onInsert={fields.insert}
                />
              </div>
              <div className="basis-full">
                <CalendarAvailabilityInComposer
                  open={calendarOpen}
                  onInsert={(insertion) => {
                    setCalendarInsertion({
                      id: crypto.randomUUID(),
                      text: `\n\n${insertion.plainText}`,
                      links: insertion.links,
                      introduction: insertion.introduction,
                      closing: insertion.closing,
                    });
                    setConfirm(false);
                  }}
                />
              </div>
            </div>
            <ComposerBody
              form={form}
              insert={calendarInsertion}
              inlineInsert={fields.insertion}
              onChange={(html, text) => {
                setForm((f) => ({ ...f, body: text, bodyHtml: html }));
                setConfirm(false);
              }}
              disabled={mutating}
            />
          </div>
          <EmailAttachments
            files={files}
            onChange={changeFiles}
            onBusy={setUploading}
            onError={setErr}
            disabled={mutating}
          />
          <div className="flex flex-wrap items-center gap-5 border-t border-border bg-background/60 px-5 py-3 text-xs">
            <label className="flex items-center gap-2">
              <Switch
                data-testid="switch-track-opens"
                checked={form.trackOpens}
                onCheckedChange={(v) => set('trackOpens', v)}
              />{' '}
              Track pixel loads
            </label>
            <label className="flex items-center gap-2">
              <Switch
                data-testid="switch-track-clicks"
                checked={form.trackClicks}
                onCheckedChange={(v) => set('trackClicks', v)}
              />{' '}
              Link tracking
            </label>
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">
              {form.body.length.toLocaleString()} chars
            </span>
          </div>
          {err && (
            <div
              className="border-t border-destructive/30 bg-destructive/5 px-5 py-3 text-sm text-destructive"
              data-testid="text-compose-error"
            >
              {err}
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:justify-end">
            <button
              data-testid="button-save-draft"
              disabled={!valid || busy}
              onClick={() => {
                void saveOnly();
              }}
              className="inline-flex items-center justify-center gap-2 rounded-sm border border-border px-4 py-2 text-sm font-medium hover:border-foreground/40 disabled:opacity-40"
            >
              {create.isPending || update.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}{' '}
              Save draft
            </button>
            <button
              data-testid="button-review-send"
              disabled={!valid || busy || !!deliveryIssue}
              onClick={() => {
                void saveThenConfirm();
              }}
              className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform hover:bg-primary/90 active:scale-[0.98] disabled:opacity-40"
            >
              <Send className="size-4" /> Save & review send
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent className="rounded-md bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">
              Send via your Gmail?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <ComposerDeliveryWarning issue={deliveryIssue} />
                <ComposeReview
                  form={form}
                  files={files}
                  recipients={recipients}
                />
                <Caveat>
                  This really sends. Signals that follow are hints, not read
                  receipts.
                </Caveat>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-send">
              Not yet
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-confirm-send"
              onClick={(e) => {
                e.preventDefault();
                void doSend();
              }}
              disabled={send.isPending || !!deliveryIssue}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {send.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <Send className="mr-2 size-4" />
              )}{' '}
              Send now
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
