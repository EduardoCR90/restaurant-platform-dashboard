# Reanudar el alta de Basilio (#83)

La solicitud `1a962f2c-2e56-4702-b414-87669491f5fa` tiene aprobada la versión `0.15.0` del template. GitHub devuelve el mismo árbol para el commit aprobado `9ca28ae392589adc0f6433b7428fbb7fd150194d` y para el merge `4df77808865ab01a3387ea565f67e480a487ed38`. La comparación antigua de commits falló antes de generar el repositorio. Sanity consta como completado para `xwqfvidd / production`. El trabajo web quedó en `queued`, sin ID de repo, hash de especificación ni invitación registrada.

## Tras desplegar la corrección

1. Confirma que las funciones `astro-provisioning` y `restaurant-provisioning` corresponden al commit validado. El rollout automático de esta PR usa `[deploy:content] [deploy:provisioning]`. El despliegue no reanuda el expediente.
2. En **Supabase → proyecto wanrzgumoamryuybmopa → SQL Editor**, ejecuta el bloque de abajo. Habilita exclusivamente un reintento de ese expediente y su trabajo web. Si los checkpoints cambiaron, la transacción se cancela.
3. Entra como Super Admin en la [solicitud existente](https://restaurant-platform-dashboard-xi.vercel.app/administration/restaurants/new?alta=1a962f2c-2e56-4702-b414-87669491f5fa). Pulsa **Actualizar estado** y, cuando aparezca, pulsa una vez **Reintentar etapa segura**. Esa segunda acción solicita `retry` con el mismo UUID. Mantén el seguimiento hasta la confirmación de GitHub Pages y la invitación.
4. Si el seguimiento muestra un conflicto de procedencia, conserva el expediente y revisa ese repositorio. El reintento solo adopta un repositorio preexistente cuando GitHub confirma su origen. Deja la validación de publicación, invitación y acceso de Propietario a Dot.

```sql
begin;
do $$
declare
  parent public.restaurant_provisioning_jobs;
  child public.astro_provisioning_jobs;
begin
  select * into strict parent from public.restaurant_provisioning_jobs
  where request_id = '1a962f2c-2e56-4702-b414-87669491f5fa'
    and slug = 'basilio' and stage = 'astro' and status = 'failed'
    and error_code = 'astro' and lease_token is null
    and invitation_id is null and client_user_id is null
  for update;

  select a.* into strict child
  from public.astro_provisioning_jobs a
  join public.sanity_provisioning_jobs s on s.request_id = a.sanity_request_id
  join public.template_releases t on (t.template_key, t.version) = (a.template_key, a.template_version)
  where a.request_id = parent.astro_request_id
    and a.request_id = '93866736-ce3d-495c-a36d-d0ea3162e118'
    and a.sanity_request_id = parent.sanity_request_id
    and a.restaurant_id = parent.restaurant_id and a.integration_id = parent.integration_id
    and s.restaurant_id = parent.restaurant_id and s.integration_id = parent.integration_id
    and s.external_project_id = 'xwqfvidd' and s.dataset = 'production'
    and s.status = 'succeeded' and s.stage = 'completed'
    and (a.template_key, a.template_version) = (parent.template_key, parent.template_version)
    and a.template_version = '0.15.0'
    and a.source_template_commit = '9ca28ae392589adc0f6433b7428fbb7fd150194d'
    and t.source_commit = a.source_template_commit and t.distribution_hash = a.distribution_hash
    and a.status = 'failed' and a.stage = 'queued' and a.error_code = 'template_mismatch'
    and a.repository = 'EduardoCR90/basilio-restaurant'
    and a.lease_token is null and a.repository_id is null
    and a.specification_hash is null and a.source_commit is null
    and a.manifest_hash is null and a.deployment_id is null
  for update of a;

  update public.astro_provisioning_jobs set retryable = true
    where request_id = child.request_id and not retryable;
  update public.restaurant_provisioning_jobs set retryable = true
    where request_id = parent.request_id and not retryable;
end;
$$;
select r.status, r.stage, r.retryable, a.retryable as astro_retryable
from public.restaurant_provisioning_jobs r
join public.astro_provisioning_jobs a on a.request_id = r.astro_request_id
where r.request_id = '1a962f2c-2e56-4702-b414-87669491f5fa';
commit;
```

El resultado esperado antes de volver al dashboard es `failed / astro / true / true`. El registro de los intentos y la invitación se conservan en el flujo habitual.
