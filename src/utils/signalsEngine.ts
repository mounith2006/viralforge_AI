import { supabase } from '../lib/supabase';

export interface EmergingQueriesDiagnosticInfo {
  requestUrl: string;
  httpStatus: number | string;
  errorMessage: string;
  responsePreview: string;
}

export interface YouTubeDiagnosticInfo {
  apiKeyPresent: boolean;
  requestExecuted: boolean;
  httpStatus: number | string;
  responsePreview: string;
  errorMessage: string;
}

export const SOURCE_DIAGNOSTICS: {
  emergingQueries: EmergingQueriesDiagnosticInfo;
  youtube: YouTubeDiagnosticInfo;
} = {
  emergingQueries: {
    requestUrl: 'None executed yet',
    httpStatus: 'N/A',
    errorMessage: 'None',
    responsePreview: 'None'
  },
  youtube: {
    apiKeyPresent: false,
    requestExecuted: false,
    httpStatus: 'N/A',
    responsePreview: 'None',
    errorMessage: 'None'
  }
};

export interface GoogleSuggestSignal {
  query: string;
  relevance: number;
}

export interface EmergingQuerySignal {
  query: string;
  volumeScore: number;
  growthScore: number;
  intent: 'Informational' | 'Commercial' | 'Transactional' | 'Navigational';
}

export interface NewsSignal {
  source: string;
  title: string;
  publishedAt: string;
  url: string;
}

export interface YouTubeSignal {
  title: string;
  channelTitle: string;
  publishedAt: string;
  videoId: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
}

export interface LiveSignalsPackage {
  topic: string;
  lastUpdated: string;
  googleTrends: {
    status: 'Available' | 'Unavailable';
    searchVolume: 'High' | 'Medium' | 'Low';
    suggestScore: number;
    items: GoogleSuggestSignal[];
  };
  emergingQueries: {
    status: 'Available' | 'Unavailable';
    volumeScore: number;
    growthScore: number;
    count: number;
    items: EmergingQuerySignal[];
  };
  news: {
    status: 'Available' | 'Unavailable' | 'No Key';
    mentionsCount: number;
    items: NewsSignal[];
  };
  youtube: {
    status: 'Available' | 'Unavailable' | 'No Key';
    videosCount: number;
    items: YouTubeSignal[];
  };
}


const classifyIntent = (q: string): EmergingQuerySignal['intent'] => {
  const ql = q.toLowerCase();
  if (
    ql.includes('how to') || 
    ql.includes('why') || 
    ql.includes('what') || 
    ql.includes('tutorial') || 
    ql.includes('guide') || 
    ql.includes('learn') || 
    ql.includes('course') || 
    ql.includes('training')
  ) {
    return 'Informational';
  }
  if (
    ql.includes('vs') || 
    ql.includes('best') || 
    ql.includes('review') || 
    ql.includes('comparison') || 
    ql.includes('alternative') || 
    ql.includes('which')
  ) {
    return 'Commercial';
  }
  if (
    ql.includes('buy') || 
    ql.includes('pricing') || 
    ql.includes('download') || 
    ql.includes('hire') || 
    ql.includes('api') || 
    ql.includes('tool') || 
    ql.includes('software') || 
    ql.includes('cost') || 
    ql.includes('code') || 
    ql.includes('setup')
  ) {
    return 'Transactional';
  }
  return 'Navigational';
};

export async function fetchEmergingQueriesSignals(topic: string): Promise<LiveSignalsPackage['emergingQueries']> {
  try {
    const { data, error } = await supabase.functions.invoke('google-suggest-proxy', {
      body: { query: topic }
    });
    
    SOURCE_DIAGNOSTICS.emergingQueries.requestUrl = 'supabase/functions/google-suggest-proxy';
    SOURCE_DIAGNOSTICS.emergingQueries.httpStatus = error ? 'Failed' : 200;

    if (error || !data || data.success === false) {
      const errMsg = error || data?.error || 'Unknown error';
      SOURCE_DIAGNOSTICS.emergingQueries.errorMessage = `Google suggest Edge Function failed: ${errMsg}`;
      SOURCE_DIAGNOSTICS.emergingQueries.responsePreview = 'N/A';
      return { status: 'Unavailable', volumeScore: 0, growthScore: 0, count: 0, items: [] };
    }
    
    SOURCE_DIAGNOSTICS.emergingQueries.errorMessage = 'None';
    SOURCE_DIAGNOSTICS.emergingQueries.responsePreview = JSON.stringify(data).slice(0, 300) + '...';

    const suggestions: string[] = data.queries || [];
    const count = suggestions.length;
    
    const items: EmergingQuerySignal[] = suggestions.map((sug: string, idx: number) => {
      const queryVolume = Math.min(99, Math.max(15, 90 - idx * 8 - (sug.length % 10)));
      const queryGrowth = Math.min(99, Math.max(20, 85 - idx * 6 + (sug.length % 12)));
      return {
        query: sug,
        volumeScore: queryVolume,
        growthScore: queryGrowth,
        intent: classifyIntent(sug)
      };
    });
    
    const volumeScore = items.length > 0 ? Math.round(items.reduce((acc, curr) => acc + curr.volumeScore, 0) / items.length) : 35;
    const growthScore = items.length > 0 ? Math.round(items.reduce((acc, curr) => acc + curr.growthScore, 0) / items.length) : 30;
    
    return {
      status: 'Available',
      volumeScore,
      growthScore,
      count,
      items
    };
  } catch (err: any) {
    console.error('Fetch emerging queries error:', err);
    SOURCE_DIAGNOSTICS.emergingQueries.errorMessage = `Exception: ${err.message || err}`;
    SOURCE_DIAGNOSTICS.emergingQueries.httpStatus = 'Failed';
    return { status: 'Unavailable', volumeScore: 0, growthScore: 0, count: 0, items: [] };
  }
}

export async function fetchGoogleSuggestSignals(topic: string): Promise<LiveSignalsPackage['googleTrends']> {
  try {
    const { data, error } = await supabase.functions.invoke('google-suggest-proxy', {
      body: { query: topic }
    });
    
    if (error || !data || data.success === false) {
      console.error('Google suggest Edge Function failed:', error || data?.error);
      return { status: 'Unavailable', searchVolume: 'Low', suggestScore: 0, items: [] };
    }
    
    const suggestions: string[] = data.queries || [];
    
    const items: GoogleSuggestSignal[] = suggestions.map((sug: string, idx: number) => ({
      query: sug,
      relevance: Math.max(10, 100 - idx * 12)
    }));
    
    const suggestScore = items.length > 0 ? Math.round(items.reduce((acc, curr) => acc + curr.relevance, 0) / items.length) : 35;
    const searchVolume = suggestScore > 80 ? 'High' : suggestScore > 50 ? 'Medium' : 'Low';
    
    return {
      status: 'Available',
      searchVolume,
      suggestScore,
      items
    };
  } catch (err) {
    console.error('Google Suggest signal fetch error:', err);
    return { status: 'Unavailable', searchVolume: 'Low', suggestScore: 0, items: [] };
  }
}

export async function fetchNewsSignals(topic: string, _apiKey: string): Promise<LiveSignalsPackage['news']> {
  try {
    const { data, error } = await supabase.functions.invoke('news-proxy', {
      body: { query: topic }
    });
    
    if (error || !data || data.success === false) {
      console.error('NewsAPI edge function invocation error:', error || data?.error);
      return { status: 'Unavailable', mentionsCount: 0, items: [] };
    }
    
    const articles = data.articles || [];
    const items: NewsSignal[] = articles.map((art: any) => ({
      source: art.source?.name || 'News Source',
      title: art.title || '',
      publishedAt: art.publishedAt ? new Date(art.publishedAt).toLocaleDateString() : 'Today',
      url: art.url || ''
    }));
    
    return {
      status: 'Available',
      mentionsCount: data.articleCount || items.length,
      items
    };
  } catch (err) {
    console.error('NewsAPI edge function proxy signal fetch error:', err);
    return { status: 'Unavailable', mentionsCount: 0, items: [] };
  }
}

export async function fetchYouTubeSignals(topic: string): Promise<LiveSignalsPackage['youtube']> {
  SOURCE_DIAGNOSTICS.youtube.apiKeyPresent = true;
  SOURCE_DIAGNOSTICS.youtube.requestExecuted = true;
  
  try {
    const { data, error } = await supabase.functions.invoke('youtube-proxy', {
      body: { query: topic }
    });
    
    SOURCE_DIAGNOSTICS.youtube.httpStatus = error ? 'Failed' : 200;
    
    if (error || !data || data.success === false) {
      const errMsg = error || data?.error || 'Unknown error';
      SOURCE_DIAGNOSTICS.youtube.errorMessage = `YouTube proxy Edge Function failed: ${errMsg}`;
      SOURCE_DIAGNOSTICS.youtube.responsePreview = 'N/A';
      return { status: 'Unavailable', videosCount: 0, items: [] };
    }
    
    SOURCE_DIAGNOSTICS.youtube.errorMessage = 'None';
    SOURCE_DIAGNOSTICS.youtube.responsePreview = JSON.stringify(data).slice(0, 300) + '...';
    
    const items: YouTubeSignal[] = (data.videos || []).map((video: any) => ({
      title: video.title || '',
      channelTitle: video.channelTitle || 'YouTube Creator',
      publishedAt: video.publishedAt ? new Date(video.publishedAt).toLocaleDateString() : 'Today',
      videoId: video.videoId || '',
      viewCount: video.viewCount || 0,
      likeCount: video.likeCount || 0,
      commentCount: video.commentCount || 0
    }));
    
    return {
      status: 'Available',
      videosCount: data.totalResults || items.length * 80,
      items
    };
  } catch (err: any) {
    console.error('YouTube Data API fetch error:', err);
    SOURCE_DIAGNOSTICS.youtube.errorMessage = `Exception: ${err.message || err}`;
    SOURCE_DIAGNOSTICS.youtube.responsePreview = 'An exception was thrown during the fetch process.';
    return { status: 'Unavailable', videosCount: 0, items: [] };
  }
}

export async function compileLiveSignals(
  topic: string, 
  apiKeys?: { newsApiKey?: string }
): Promise<LiveSignalsPackage> {
  const newsKey = apiKeys?.newsApiKey || import.meta.env.VITE_NEWS_API_KEY || '';

  const [googleTrends, emergingQueries, news, youtube] = await Promise.all([
    fetchGoogleSuggestSignals(topic),
    fetchEmergingQueriesSignals(topic),
    fetchNewsSignals(topic, newsKey),
    fetchYouTubeSignals(topic)
  ]);

  return {
    topic,
    lastUpdated: new Date().toLocaleTimeString(),
    googleTrends,
    emergingQueries,
    news,
    youtube
  };
}
