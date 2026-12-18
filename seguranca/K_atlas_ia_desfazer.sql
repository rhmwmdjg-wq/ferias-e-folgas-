-- Desfaz a Parte K (Atlas IA 2.0). ATENÇÃO: apaga as conversas e o histórico
-- de uso da IA. Nenhum dado de servidores, férias, folgas ou horas é tocado.
drop function if exists public.ai_reservar_uso(text);
drop table if exists public.ai_feedback, public.ai_messages, public.ai_conversations,
  public.ai_usage, public.ai_audit_logs, public.ai_settings;
