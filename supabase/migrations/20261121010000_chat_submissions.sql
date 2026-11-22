BEGIN;

CREATE TABLE public.chat_submissions (
  user_id uuid NOT NULL REFERENCES public.users ON DELETE CASCADE,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  session_id uuid NOT NULL REFERENCES public.chat_sessions ON DELETE CASCADE,
  response jsonb NOT NULL,
  PRIMARY KEY (user_id, request_id)
);
ALTER TABLE public.chat_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.chat_submissions TO service_role;

-- Publish a completed turn atomically. Concurrent completions with the same
-- key return the original response; a failed transaction leaves the key free.
CREATE FUNCTION public.save_chat_submission(p_user uuid, p_request uuid, p_fingerprint text,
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
  INSERT INTO public.messages(session_id,role,content,confidence,source,created_at)
  VALUES(sid, CASE WHEN handoff THEN 'system' ELSE 'assistant' END,
    CASE WHEN handoff THEN 'Câu hỏi của bạn đã được chuyển cho kỹ sư nông nghiệp.' ELSE p_result->>'answer' END,
    (p_result->>'confidence')::double precision,p_result->>'source',clock_timestamp()) RETURNING id INTO reply_id;
  result := p_result || jsonb_build_object('sessionId',sid,'messageId',reply_id,'queueId',queue_id,'engineerQueued',handoff);
  INSERT INTO public.chat_submissions VALUES(p_user,p_request,p_fingerprint,sid,result);
  RETURN jsonb_build_object('created', true, 'response', result);
END;
$$;
REVOKE ALL ON FUNCTION public.save_chat_submission(uuid,uuid,text,uuid,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_chat_submission(uuid,uuid,text,uuid,text,text,text,jsonb) TO service_role;

INSERT INTO storage.buckets(id,name,public) VALUES ('chat-photos','chat-photos',false)
ON CONFLICT (id) DO UPDATE SET public=false;
CREATE POLICY private_chat_photos ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'chat-photos') WITH CHECK (bucket_id <> 'chat-photos');

COMMIT;
