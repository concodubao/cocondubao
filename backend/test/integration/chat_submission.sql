BEGIN;
DO $test$
DECLARE
  farmer uuid;
  other_user uuid;
  attempt uuid := gen_random_uuid();
  first_result jsonb;
  replay jsonb;
  sid uuid;
  answer jsonb := '{"answer":null,"confidence":0.1,"source":"rag_low_conf","needEngineer":true}';
BEGIN
  INSERT INTO public.users(role) VALUES ('farmer') RETURNING id INTO farmer;
  INSERT INTO public.users(role) VALUES ('farmer') RETURNING id INTO other_user;
  first_result := public.save_chat_submission(farmer,attempt,'same',NULL,'rice','First?',NULL,answer);
  sid := (first_result->'response'->>'sessionId')::uuid;
  ASSERT (first_result->>'created')::boolean;
  ASSERT EXISTS (SELECT 1 FROM public.engineer_queue q JOIN public.messages m ON m.id=q.message_id
    WHERE q.id=(first_result->'response'->>'queueId')::uuid AND m.session_id=sid);
  replay := public.save_chat_submission(farmer,attempt,'same',NULL,'rice','First?',NULL,answer);
  ASSERT NOT (replay->>'created')::boolean AND replay->'response'=first_result->'response';
  ASSERT (SELECT count(*)=2 FROM public.messages WHERE session_id=sid);

  BEGIN
    PERFORM public.save_chat_submission(farmer,attempt,'different',NULL,'rice','Second?',NULL,answer);
    RAISE EXCEPTION 'Reused id accepted with different content';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  BEGIN
    PERFORM public.save_chat_submission(other_user,attempt,'same',sid,'rice','First?',NULL,answer);
    RAISE EXCEPTION 'Foreign session accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  ASSERT NOT has_function_privilege('anon','public.save_chat_submission(uuid,uuid,text,uuid,text,text,text,jsonb)','EXECUTE');
  ASSERT NOT (SELECT public FROM storage.buckets WHERE id='chat-photos');
END
$test$;
ROLLBACK;
