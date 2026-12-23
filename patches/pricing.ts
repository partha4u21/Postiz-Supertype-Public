export interface PricingInnerInterface {
  current: string;
  month_price: number;
  year_price: number;
  channel?: number;
  posts_per_month: number;
  /** Soft marketing cap; enforced as posts_per_month (5/day ≈ 150/month). */
  posts_per_day?: number;
  /** Free plan: one non-X provider. X requires a paid plan + optional add-on. */
  allow_x?: boolean;
  team_members: boolean;
  community_features: boolean;
  featured_by_gitroom: boolean;
  ai: boolean;
  import_from_channels: boolean;
  image_generator?: boolean;
  image_generation_count: number;
  generate_videos: number;
  clipping_minutes: number;
  automation_runs: number; // comment automation runs a month, one run is one person answered on one post
  public_api: boolean;
  webhooks: number;
  autoPost: boolean;
}
export interface PricingInterface {
  [key: string]: PricingInnerInterface;
}

// Local fork: scheduling only. AI copilot, images, videos and clipping are off.
// FREE: 1 non-X channel, 5 posts/day. NANO: $1, 1 channel, 100 posts/day.
export const pricing: PricingInterface = {
  FREE: {
    current: 'FREE',
    month_price: 0,
    year_price: 0,
    channel: 1,
    image_generation_count: 0,
    posts_per_day: 5,
    posts_per_month: 150,
    allow_x: false,
    team_members: false,
    community_features: false,
    featured_by_gitroom: false,
    ai: false,
    import_from_channels: false,
    image_generator: false,
    public_api: false,
    webhooks: 0,
    autoPost: false,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 0,
  },
  NANO: {
    current: 'NANO',
    month_price: 1,
    year_price: 10,
    channel: 1,
    allow_x: true,
    posts_per_day: 100,
    posts_per_month: 3000,
    image_generation_count: 0,
    team_members: false,
    ai: false,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: false,
    image_generator: false,
    public_api: false,
    webhooks: 0,
    autoPost: false,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 0,
  },
  STANDARD: {
    current: 'STANDARD',
    month_price: 9,
    year_price: 90,
    channel: 5,
    allow_x: true,
    posts_per_month: 1000000,
    image_generation_count: 0,
    team_members: false,
    ai: false,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: true,
    image_generator: false,
    public_api: true,
    webhooks: 2,
    autoPost: false,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 1000,
  },
  TEAM: {
    current: 'TEAM',
    month_price: 19,
    year_price: 190,
    channel: 10,
    allow_x: true,
    posts_per_month: 1000000,
    image_generation_count: 0,
    community_features: true,
    team_members: true,
    featured_by_gitroom: true,
    ai: false,
    import_from_channels: true,
    image_generator: false,
    public_api: true,
    webhooks: 10,
    autoPost: true,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 3000,
  },
  PRO: {
    current: 'PRO',
    month_price: 29,
    year_price: 290,
    channel: 30,
    allow_x: true,
    posts_per_month: 1000000,
    image_generation_count: 0,
    community_features: true,
    team_members: true,
    featured_by_gitroom: true,
    ai: false,
    import_from_channels: true,
    image_generator: false,
    public_api: true,
    webhooks: 30,
    autoPost: true,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 10000,
  },
  ULTIMATE: {
    current: 'ULTIMATE',
    month_price: 49,
    year_price: 490,
    channel: 100,
    allow_x: true,
    posts_per_month: 1000000,
    image_generation_count: 0,
    community_features: true,
    team_members: true,
    featured_by_gitroom: true,
    ai: false,
    import_from_channels: true,
    image_generator: false,
    public_api: true,
    webhooks: 10000,
    autoPost: true,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 30000,
  },
};
