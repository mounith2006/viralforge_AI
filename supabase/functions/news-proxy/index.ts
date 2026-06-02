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
    const { query } = await req.json()
    
    if (!query) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing query parameter in request body" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }
    
    const apiKey = Deno.env.get("NEWS_API_KEY")
    if (!apiKey) {
      return new Response(
        JSON.stringify({ success: false, error: "NEWS_API_KEY secret is not set in Deno environment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(query)}&sortBy=popularity&pageSize=5&apiKey=${encodeURIComponent(apiKey)}`
    
    const response = await fetch(url)
    const data = await response.json()

    if (!response.ok || data.status === 'error') {
      const errorMsg = data.message || `NewsAPI returned HTTP ${response.status}`
      return new Response(
        JSON.stringify({ success: false, error: errorMsg }),
        { status: response.status || 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      )
    }

    return new Response(
      JSON.stringify({
        success: true,
        articleCount: data.totalResults || 0,
        articles: data.articles || []
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    )

  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, error: error.message || "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    )
  }
})
