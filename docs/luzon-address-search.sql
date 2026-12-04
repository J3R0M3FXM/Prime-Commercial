CREATE OR REPLACE FUNCTION public.search_luzon_places(query_text text, result_limit integer DEFAULT 8)
RETURNS TABLE(id text,name text,formatted text,city text,province text,region text,latitude double precision,longitude double precision,kind text,category text,osm_url text)
LANGUAGE sql STABLE SET search_path TO public,extensions AS $$
WITH tokens AS (SELECT array_agg('%'||replace(replace(replace(token,'\','\\'),'%','\%'),'_','\_')||'%') patterns FROM regexp_split_to_table(lower(unaccent(trim(query_text))), E'\\s+') token WHERE length(token)>0),
candidates AS MATERIALIZED (
 SELECT p.* FROM public.luzon_places p, tokens t
 WHERE length(trim(query_text)) BETWEEN 3 AND 240 AND p.search_text ILIKE ('%' || (SELECT token FROM regexp_split_to_table(lower(unaccent(trim(query_text))), E'\\s+') token ORDER BY length(token) DESC LIMIT 1) || '%') AND p.search_text ILIKE ALL(t.patterns)
 LIMIT 500
)
SELECT p.id,p.name,trim(concat_ws(', ',nullif(p.name,''),nullif(p.address_line1,''),nullif(p.city,''),nullif(p.province,''),nullif(p.region,''),'Philippines')),p.city,p.province,p.region,p.latitude,p.longitude,p.kind,p.category,p.osm_url
FROM candidates p ORDER BY CASE WHEN lower(p.name)=lower(trim(query_text)) THEN 0 ELSE 1 END, similarity(lower(p.search_text),lower(trim(query_text))) DESC,p.name
LIMIT least(greatest(coalesce(result_limit,8),1),20);
$$;
GRANT USAGE ON SCHEMA public, extensions TO anon;
GRANT SELECT ON public.luzon_places TO anon;
-- RLS remains enabled; this is the public OSM dataset only.
DROP POLICY IF EXISTS luzon_open_address_read ON public.luzon_places;
CREATE POLICY luzon_open_address_read ON public.luzon_places FOR SELECT TO anon USING (true);
GRANT EXECUTE ON FUNCTION public.search_luzon_places(text, integer) TO anon;
