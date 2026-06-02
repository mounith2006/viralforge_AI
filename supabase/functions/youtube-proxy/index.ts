import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    let body;
    try {
      body = await req.json()
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid JSON in request body" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const { query } = body
    if (!query) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing query parameter in request body" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const apiKey = Deno.env.get("YOUTUBE_API_KEY")
    if (!apiKey) {
      return new Response(
        JSON.stringify({ success: false, error: "YOUTUBE_API_KEY secret is not set in Deno environment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    // 1. Fetch YouTube Search Results
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=id,snippet&type=video&q=${encodeURIComponent(query)}&maxResults=5&key=${encodeURIComponent(apiKey)}`
    
    let searchRes;
    try {
      searchRes = await fetch(searchUrl)
    } catch (err: any) {
      return new Response(
        JSON.stringify({ success: false, error: `Network failure calling YouTube search: ${err.message || err}` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const searchStatus = searchRes.status

    if (!searchRes.ok) {
      let errorMsg = `YouTube Search API returned HTTP ${searchStatus}`
      let quotaExceeded = false
      
      try {
        const errorData = await searchRes.json()
        errorMsg = errorData.error?.message || errorMsg
        
        // Quota detection
        const errors = errorData.error?.errors || []
        const hasQuotaReason = errors.some((e: any) => e.reason === 'quotaExceeded')
        if (hasQuotaReason || errorMsg.toLowerCase().includes('quota') || errorMsg.toLowerCase().includes('limit')) {
          quotaExceeded = true
        }
      } catch {
        // Fallback if error payload cannot be parsed as JSON
      }

      if (quotaExceeded) {
        return new Response(
          JSON.stringify({ success: false, error: "YouTube API quota exceeded", quotaExceeded: true }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        )
      }

      // Map status codes
      let clientStatus = searchStatus
      if (searchStatus === 401) {
        errorMsg = "Unauthorized - Invalid YouTube API Key"
      } else if (searchStatus === 403) {
        errorMsg = "Forbidden - YouTube API access denied"
      } else if (searchStatus === 429) {
        errorMsg = "Too Many Requests - Rate limit exceeded"
      }

      return new Response(
        JSON.stringify({ success: false, error: errorMsg }),
        { status: clientStatus || 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const searchData = await searchRes.json()
    const searchItems = searchData.items || []

    if (searchItems.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          videos: [],
          totalResults: 0
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const videoIds = searchItems.map((item: any) => item.id?.videoId).filter(Boolean).join(',')

    if (!videoIds) {
      return new Response(
        JSON.stringify({
          success: true,
          videos: [],
          totalResults: searchData.pageInfo?.totalResults || 0
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    // 2. Fetch Video Statistics
    const statsUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${videoIds}&key=${encodeURIComponent(apiKey)}`
    
    let statsRes;
    try {
      statsRes = await fetch(statsUrl)
    } catch (err: any) {
      return new Response(
        JSON.stringify({ success: false, error: `Network failure calling YouTube video statistics: ${err.message || err}` }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const statsStatus = statsRes.status

    if (!statsRes.ok) {
      let errorMsg = `YouTube Videos API returned HTTP ${statsStatus}`
      let quotaExceeded = false

      try {
        const errorData = await statsRes.json()
        errorMsg = errorData.error?.message || errorMsg
        const errors = errorData.error?.errors || []
        const hasQuotaReason = errors.some((e: any) => e.reason === 'quotaExceeded')
        if (hasQuotaReason || errorMsg.toLowerCase().includes('quota') || errorMsg.toLowerCase().includes('limit')) {
          quotaExceeded = true
        }
      } catch {
        // Fallback
      }

      if (quotaExceeded) {
        return new Response(
          JSON.stringify({ success: false, error: "YouTube API quota exceeded", quotaExceeded: true }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        )
      }

      let clientStatus = statsStatus
      if (statsStatus === 401) {
        errorMsg = "Unauthorized - Invalid YouTube API Key"
      } else if (statsStatus === 403) {
        errorMsg = "Forbidden - YouTube API access denied"
      } else if (statsStatus === 429) {
        errorMsg = "Too Many Requests - Rate limit exceeded"
      }

      return new Response(
        JSON.stringify({ success: false, error: errorMsg }),
        { status: clientStatus || 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const statsData = await statsRes.json()
    const rawVideos = statsData.items || []

    const normalizedVideos = rawVideos.map((video: any) => {
      const stats = video.statistics || {}
      const snippet = video.snippet || {}
      return {
        title: snippet.title || '',
        channelTitle: snippet.channelTitle || 'YouTube Creator',
        publishedAt: snippet.publishedAt || 'Today',
        videoId: video.id || '',
        viewCount: parseInt(stats.viewCount || '0', 10),
        likeCount: parseInt(stats.likeCount || '0', 10),
        commentCount: parseInt(stats.commentCount || '0', 10)
      }
    })

    const totalResults = searchData.pageInfo?.totalResults || normalizedVideos.length * 80

    return new Response(
      JSON.stringify({
        success: true,
        videos: normalizedVideos,
        totalResults
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    )

  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, error: error.message || "Unknown error occurred" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    )
  }
})
