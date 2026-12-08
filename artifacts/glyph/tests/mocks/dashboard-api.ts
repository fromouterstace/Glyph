export const getGetOverviewQueryKey = () => ['overview'];
export const getListActivityQueryKey = () => ['activity'];

export const useGetOverview = () => ({
  data: {
    readOnly: false,
    totalSent: 2,
    totalOpens: 1,
    totalClicks: 0,
    openRate: 50,
    clickRate: 0,
    unreadCount: 1,
    daily: [],
    outreach: {
      activeSequences: 1,
      activeEnrollments: 0,
      dueEnrollments: 0,
      processingEnrollments: 0,
      pausedEnrollments: 0,
      needsAttentionEnrollments: 0,
      draftEmails: 0,
      sendingEmails: 0,
      uncertainEmails: 0,
      failedEmails: 0,
    },
  },
  isLoading: false,
  isError: false,
  refetch: () => {},
});

export const useListActivity = () => ({
  data: { items: [] },
  isLoading: false,
  isError: false,
  refetch: () => {},
});

export const useListMessages = () => ({
  data: {
    items: [
      {
        id: 'message-a',
        subject: 'A thoughtful follow-up',
        recipientName: 'Rae Chen',
        recipientEmail: 'rae@example.com',
        status: 'sent',
        deliverySource: 'gmail',
        lastActivityAt: null,
        sentAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        opens: 0,
        clicks: 0,
        replies: 0,
      },
    ],
  },
  isLoading: false,
  isError: false,
  isSuccess: true,
  refetch: () => {},
});

export const useGetConnection = () => ({
  data: { authorized: false, message: 'Connect Gmail to send.' },
});
