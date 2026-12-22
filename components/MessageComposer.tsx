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
  const [when, setWhen] = useState<"now" | "later">("now");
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
        <fieldset className="msg-when">
          <legend className="msg-label">When</legend>
          <label className="msg-opt"><input type="radio" name="when" value="now" checked={when === "now"} onChange={() => setWhen("now")} />Right away</label>
          <label className="msg-opt"><input type="radio" name="when" value="later" checked={when === "later"} onChange={() => setWhen("later")} />Schedule for later</label>
          {when === "later" && (
            <span className="msg-when-pick">
              <label>Date<input type="date" name="postDate" required /></label>
              <label>Time<input type="time" name="postTime" required defaultValue="09:00" /></label>
              <span className="muted">Eastern time (New Jersey)</span>
            </span>
          )}
        </fieldset>
        <span className="muted msg-count">{text.length}/{MAX_MESSAGE}</span>
        <button className="gold" disabled={text.trim().length === 0}><Icon name="send" size={18} />{when === "later" ? "Schedule it" : "Post to dashboards"}</button>
      </div>
    </form>
  );
}
