export type MailboxContext = {
  connectionId: string;
  email: string;
  identity: string;
  generation?: string;
  replyIdentity?: string;
};
