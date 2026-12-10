"use client";
import { useState } from "react";
import { postMessage } from "@/app/manager/actions";
import EmployeePicker from "./EmployeePicker";
import Icon from "./Icon";
import { MAX_MESSAGE } from "@/lib/messagesCore";

/** Quick post: write it, choose who gets it (everyone by default), post. */
export default function MessageComposer({ staff }: { staff: { id: string; name: string }[] }) {
  const [ids, setIds] = useState<string[]>([]);
  const [text, setText] = useState("");
  return (
    <form action={postMessage} className="msg-compose">
      <label htmlFor="msg-body" className="msg-label">Message</label>
      <textarea id="msg-body" name="body" rows={3} maxLength={MAX_MESSAGE} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message for the team..." required />
      <div className="msg-compose-row">
        <div className="msg-to">
          <span className="msg-label">Send to</span>
          <EmployeePicker staff={staff} value={ids} onChange={setIds} noneText="Everyone (company-wide)" someText={(n) => `${n} selected ${n === 1 ? "person" : "people"}`} clearText="Clear (send to everyone)" />
          <input type="hidden" name="audience" value={ids.join(",")} />
        </div>
        <span className="muted msg-count">{text.length}/{MAX_MESSAGE}</span>
        <button className="gold" disabled={text.trim().length === 0}><Icon name="send" size={18} />Post to dashboards</button>
      </div>
    </form>
  );
}
