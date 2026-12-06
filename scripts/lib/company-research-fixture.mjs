export function researchResult() {
  return {
    checkedAt: new Date(Date.now()).toISOString(),
    adPlatforms: [
      {
        platform: 'meta',
        status: 'active_ads_found',
        market: 'US',
        advertiserName: 'Fixture Company',
        libraryUrl: 'https://www.facebook.com/ads/library/?q=fixture',
        ads: [
          {
            url: 'https://www.facebook.com/ads/library/?id=12345',
            title: 'Fixture Meta creative',
            status: 'active',
            featured: true,
            needsImprovement: false,
          },
        ],
      },
      {
        platform: 'google',
        status: 'no_active_ads_found',
        market: 'US',
        libraryUrl:
          'https://adstransparency.google.com/?region=US&domain=company.example',
        ads: [],
      },
    ],
    websitePlatforms: [
      'shopify',
      'wix',
      'wordpress',
      'woocommerce',
      'webflow',
      'squarespace',
    ].map((name) => ({
      name,
      status: 'unable_to_verify',
      evidenceUrls: [],
    })),
    technologies: [],
  };
}
