BEGIN;
DO $test$
DECLARE
  farmer uuid;
  other_user uuid;
  attempt uuid := gen_random_uuid();
  first_result jsonb;
  replay jsonb;
  sid uuid;
  assistant_id uuid;
  original_id uuid;
  review jsonb;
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

  replay := public.save_chat_submission(farmer,gen_random_uuid(),'second',sid,'rice','Second?',NULL,
    '{"answer":"Advice","confidence":0.8,"source":"rag","needEngineer":false}');
  assistant_id := (replay->'response'->>'messageId')::uuid;
  SELECT question_message_id INTO STRICT original_id FROM public.messages WHERE id=assistant_id;
  ASSERT (SELECT role='user' AND content='Second?' FROM public.messages WHERE id=original_id);
  review := public.request_engineer_review(farmer,assistant_id);
  ASSERT (review->>'created')::boolean AND (review->>'sessionId')::uuid=sid;
  ASSERT EXISTS (SELECT 1 FROM public.engineer_queue WHERE id=(review->>'queueId')::uuid AND message_id=original_id);
  replay := public.request_engineer_review(farmer,original_id);
  ASSERT NOT (replay->>'created')::boolean AND replay->>'queueId'=review->>'queueId';
  BEGIN
    PERFORM public.request_engineer_review(other_user,assistant_id);
    RAISE EXCEPTION 'Foreign review accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public.messages SET question_message_id=NULL WHERE id=assistant_id;
  BEGIN
    PERFORM public.request_engineer_review(farmer,assistant_id);
    RAISE EXCEPTION 'Ambiguous historical reply accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  ASSERT NOT has_function_privilege('authenticated','public.request_engineer_review(uuid,uuid)','EXECUTE');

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
