BEGIN;

ALTER TABLE public.messages ADD COLUMN question_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL;

-- Keep every historical queue ID (including resolved replies and notification links).
-- Future requests share the canonical row for each question.
ALTER TABLE public.engineer_queue ADD COLUMN legacy_duplicate boolean NOT NULL DEFAULT false;
WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY message_id ORDER BY
      CASE WHEN answer_message_id IS NOT NULL THEN 0 WHEN status='resolved' THEN 1
           WHEN status='in_progress' THEN 2 ELSE 3 END, created_at, id
  ) AS position FROM public.engineer_queue WHERE message_id IS NOT NULL
)
UPDATE public.engineer_queue q SET legacy_duplicate=true FROM ranked r
WHERE q.id=r.id AND r.position>1;
CREATE UNIQUE INDEX engineer_queue_question_unique ON public.engineer_queue(message_id)
  WHERE NOT legacy_duplicate;

CREATE OR REPLACE FUNCTION public.save_chat_submission(p_user uuid, p_request uuid, p_fingerprint text,
  p_session uuid, p_crop text, p_question text, p_image text, p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  saved public.chat_submissions%ROWTYPE;
  sid uuid := p_session;
  question_id uuid;
  reply_id uuid;
  queue_id uuid;
  handoff boolean := (p_result->>'needEngineer')::boolean;
  result jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text || p_request::text, 0));
  SELECT * INTO saved FROM public.chat_submissions WHERE user_id=p_user AND request_id=p_request;
  IF FOUND THEN
    IF saved.fingerprint <> p_fingerprint THEN
      RAISE EXCEPTION 'Request ID reused for different content' USING ERRCODE='PT409';
    END IF;
    RETURN jsonb_build_object('created', false, 'response', saved.response);
  END IF;
  IF sid IS NULL THEN
    INSERT INTO public.chat_sessions(user_id,crop_type,status) VALUES(p_user,p_crop,'active') RETURNING id INTO sid;
  ELSIF NOT EXISTS (SELECT 1 FROM public.chat_sessions WHERE id=sid AND user_id=p_user) THEN
    RAISE EXCEPTION 'Session unavailable' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.messages(session_id,role,content,image_url) VALUES(sid,'user',p_question,p_image) RETURNING id INTO question_id;
  IF handoff THEN
    INSERT INTO public.engineer_queue(message_id,status) VALUES(question_id,'pending') RETURNING id INTO queue_id;
  END IF;
  INSERT INTO public.messages(session_id,role,content,confidence,source,created_at,question_message_id)
  VALUES(sid, CASE WHEN handoff THEN 'system' ELSE 'assistant' END,
    CASE WHEN handoff THEN 'Câu hỏi của bạn đã được chuyển cho kỹ sư nông nghiệp.' ELSE p_result->>'answer' END,
    (p_result->>'confidence')::double precision,p_result->>'source',clock_timestamp(),question_id) RETURNING id INTO reply_id;
  result := p_result || jsonb_build_object('sessionId',sid,'messageId',reply_id,'queueId',queue_id,'engineerQueued',handoff);
  INSERT INTO public.chat_submissions VALUES(p_user,p_request,p_fingerprint,sid,result);
  RETURN jsonb_build_object('created', true, 'response', result);
END;
$$;

CREATE FUNCTION public.request_engineer_review(p_user uuid, p_message uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  msg public.messages%ROWTYPE;
  owner_id uuid;
  question_id uuid;
  question_text text;
  candidates uuid[];
  item uuid;
  created boolean;
BEGIN
  SELECT * INTO STRICT msg FROM public.messages WHERE id=p_message;
  SELECT user_id INTO STRICT owner_id FROM public.chat_sessions WHERE id=msg.session_id;
  IF owner_id IS DISTINCT FROM p_user THEN
    RAISE EXCEPTION 'Not the session owner' USING ERRCODE='42501';
  END IF;
  IF msg.role='user' THEN
    question_id := msg.id;
  ELSIF msg.role='assistant' THEN
    question_id := msg.question_message_id;
    IF question_id IS NULL THEN
      -- Older turns have no link. An exact single candidate is safe to adopt.
      SELECT ARRAY(SELECT id FROM public.messages WHERE session_id=msg.session_id
        AND role='user' AND created_at<=msg.created_at LIMIT 2) INTO candidates;
      IF cardinality(candidates) <> 1 THEN
        RAISE EXCEPTION 'Select the original question' USING ERRCODE='PT409';
      END IF;
      question_id := candidates[1];
    END IF;
  ELSE
    RAISE EXCEPTION 'Expected a question or assistant reply' USING ERRCODE='PT400';
  END IF;
  SELECT content INTO STRICT question_text FROM public.messages
    WHERE id=question_id AND session_id=msg.session_id AND role='user';

  INSERT INTO public.engineer_queue(message_id,status) VALUES(question_id,'pending')
    ON CONFLICT (message_id) WHERE NOT legacy_duplicate DO NOTHING RETURNING id INTO item;
  created := FOUND;
  IF NOT created THEN
    SELECT id INTO STRICT item FROM public.engineer_queue WHERE message_id=question_id AND NOT legacy_duplicate;
  END IF;
  RETURN jsonb_build_object('queueId',item,'sessionId',msg.session_id,'created',created,'question',question_text);
END;
$$;
REVOKE ALL ON FUNCTION public.request_engineer_review(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_engineer_review(uuid,uuid) TO service_role;

COMMIT;
