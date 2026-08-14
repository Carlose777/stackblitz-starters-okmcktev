"use client";

import { useRef, useState } from "react";

export default function Home() {
  const [offer, setOffer] = useState("");
  const [answer, setAnswer] = useState("");
  const [status, setStatus] = useState("Ready");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);

  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const rtcConfig: RTCConfiguration = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
    ],
  };

  function waitForIce(pc: RTCPeerConnection) {
    return new Promise<void>((resolve) => {
      if (pc.iceGatheringState === "complete") {
        resolve();
        return;
      }

      const timeout = setTimeout(resolve, 5000);

      const check = () => {
        if (pc.iceGatheringState === "complete") {
          clearTimeout(timeout);
          pc.removeEventListener(
            "icegatheringstatechange",
            check
          );
          resolve();
        }
      };

      pc.addEventListener(
        "icegatheringstatechange",
        check
      );
    });
  }

  function createPeer() {
    if (peerRef.current) {
      peerRef.current.close();
    }

    const pc = new RTCPeerConnection(rtcConfig);

    pc.onconnectionstatechange = () => {
      switch (pc.connectionState) {
        case "connecting":
          setStatus("🟡 Connecting...");
          break;
        case "connected":
          setStatus("🟢 Connected");
          break;
        case "disconnected":
          setStatus("🟠 Disconnected");
          break;
        case "failed":
          setStatus("🔴 Connection failed");
          break;
        case "closed":
          setStatus("⚫ Connection closed");
          break;
      }
    };

    peerRef.current = pc;
    return pc;
  }

  async function createOffer() {
    try {
      setStatus("Creating connection...");
      setOffer("");
      setAnswer("");
      setProgress(0);

      const pc = createPeer();

      const channel = pc.createDataChannel(
        "file-transfer"
      );

      channel.binaryType = "arraybuffer";

      channel.onopen = () => {
        setStatus("🟢 Connected");
      };

      channel.onclose = () => {
        setStatus("⚫ Channel closed");
      };

      channelRef.current = channel;

      const localOffer = await pc.createOffer();

      await pc.setLocalDescription(localOffer);

      await waitForIce(pc);

      if (!pc.localDescription) {
        throw new Error("Offer unavailable");
      }

      setOffer(
        JSON.stringify(pc.localDescription)
      );

      setStatus(
        "Offer ready — send it to receiver"
      );
    } catch (error) {
      console.error(error);
      setStatus("❌ Failed to create offer");
    }
  }

  async function createAnswer() {
    try {
      if (!offer.trim()) {
        alert("Paste the sender offer first.");
        return;
      }

      setStatus("Creating answer...");
      setAnswer("");
      setProgress(0);

      const pc = createPeer();

      pc.ondatachannel = (event) => {
        const channel = event.channel;

        channel.binaryType = "arraybuffer";

        let chunks: ArrayBuffer[] = [];
        let receivedBytes = 0;
        let expectedSize = 0;
        let receivedName = "received-file";
        let receivedMime =
          "application/octet-stream";

        channel.onopen = () => {
          setStatus("🟢 Connected");
        };

        channel.onmessage = (event) => {
          if (typeof event.data === "string") {
            try {
              const message = JSON.parse(
                event.data
              );

              if (message.type === "metadata") {
                chunks = [];
                receivedBytes = 0;

                expectedSize = message.size;
                receivedName = message.name;
                receivedMime =
                  message.mime ||
                  "application/octet-stream";

                setProgress(0);
                setStatus(
                  "📥 Receiving file..."
                );
              }

              if (message.type === "done") {
                const blob = new Blob(
                  chunks,
                  { type: receivedMime }
                );

                const url =
                  URL.createObjectURL(blob);

                const link =
                  document.createElement("a");

                link.href = url;
                link.download = receivedName;

                document.body.appendChild(link);
                link.click();
                link.remove();

                setTimeout(() => {
                  URL.revokeObjectURL(url);
                }, 1000);

                setProgress(100);
                setStatus(
                  "✅ File received"
                );

                chunks = [];
                receivedBytes = 0;
              }
            } catch {
              console.log(
                "Invalid control message"
              );
            }

            return;
          }

          const chunk =
            event.data as ArrayBuffer;

          chunks.push(chunk);
          receivedBytes += chunk.byteLength;

          if (expectedSize > 0) {
            const percent = Math.round(
              (receivedBytes /
                expectedSize) *
                100
            );

            setProgress(
              Math.min(100, percent)
            );
          }
        };

        channel.onclose = () => {
          setStatus("⚫ Channel closed");
        };

        channelRef.current = channel;
      };

      const remoteOffer = JSON.parse(offer);

      if (pc.signalingState !== "stable") {
        throw new Error(
          "Peer is not ready"
        );
      }

      await pc.setRemoteDescription(
        remoteOffer
      );

      const localAnswer =
        await pc.createAnswer();

      await pc.setLocalDescription(
        localAnswer
      );

      await waitForIce(pc);

      if (!pc.localDescription) {
        throw new Error(
          "Answer unavailable"
        );
      }

      setAnswer(
        JSON.stringify(pc.localDescription)
      );

      setStatus(
        "Answer ready — send it to sender"
      );
    } catch (error) {
      console.error(error);

      setStatus(
        "❌ Could not create answer"
      );

      alert(
        "Invalid or old offer. Create a new connection."
      );
    }
  }

  async function applyAnswer() {
    try {
      const pc = peerRef.current;

      if (!pc) {
        alert(
          "Create a new connection first."
        );
        return;
      }

      if (!answer.trim()) {
        alert(
          "Paste the receiver answer."
        );
        return;
      }

      if (
        pc.signalingState !==
        "have-local-offer"
      ) {
        alert(
          "This connection is not waiting for an answer."
        );
        return;
      }

      const remoteAnswer =
        JSON.parse(answer);

      await pc.setRemoteDescription(
        remoteAnswer
      );

      setStatus("🟡 Connecting...");
    } catch (error) {
      console.error(error);

      setStatus("❌ Invalid answer");

      alert(
        "Invalid answer. Create a new connection."
      );
    }
  }

  function selectFile(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const selected =
      event.target.files?.[0];

    if (!selected) return;

    setFile(selected);
    setProgress(0);
    setStatus("📁 File selected");
  }

  async function sendFile() {
    const channel =
      channelRef.current;

    if (
      !channel ||
      channel.readyState !== "open"
    ) {
      alert(
        "Connect both devices first."
      );
      return;
    }

    if (!file) {
      alert("Select a file first.");
      return;
    }

    try {
      setStatus("📤 Sending file...");

      channel.send(
        JSON.stringify({
          type: "metadata",
          name: file.name,
          size: file.size,
          mime: file.type,
        })
      );

      const chunkSize = 16 * 1024;
      let offset = 0;

      while (offset < file.size) {
        const chunk =
          await file
            .slice(
              offset,
              offset + chunkSize
            )
            .arrayBuffer();

        while (
          channel.bufferedAmount >
          2 * 1024 * 1024
        ) {
          await new Promise(
            (resolve) =>
              setTimeout(resolve, 20)
          );
        }

        channel.send(chunk);

        offset += chunk.byteLength;

        setProgress(
          Math.round(
            (offset / file.size) * 100
          )
        );
      }

      channel.send(
        JSON.stringify({
          type: "done",
        })
      );

      setProgress(100);
      setStatus("✅ File sent");
    } catch (error) {
      console.error(error);
      setStatus(
        "❌ File transfer failed"
      );
    }
  }

  function reset() {
    peerRef.current?.close();

    peerRef.current = null;
    channelRef.current = null;

    setOffer("");
    setAnswer("");
    setFile(null);
    setProgress(0);
    setStatus("Ready");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  return (
    <main className="min-h-screen bg-black text-white px-5 py-8">
      <div className="max-w-4xl mx-auto">

        <header className="text-center py-8">
          <div className="text-5xl mb-4">
            🔐
          </div>

          <h1 className="text-4xl font-bold">
            P2P Share
          </h1>

          <p className="text-gray-400 mt-3">
            Direct device-to-device file transfer
          </p>
        </header>

        <div className="grid md:grid-cols-2 gap-5">

          {/* SENDER */}

          <section className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6">

            <h2 className="text-xl font-bold mb-5">
              📤 Sender
            </h2>

            <button
              onClick={createOffer}
              className="w-full bg-white text-black rounded-xl py-3 font-semibold"
            >
              Create New Connection
            </button>

            <label className="block text-sm text-gray-400 mt-5 mb-2">
              Your Offer
            </label>

            <textarea
              value={offer}
              readOnly
              placeholder="Your offer will appear here..."
              className="w-full h-32 bg-zinc-800 border border-zinc-700 rounded-xl p-3 text-xs outline-none"
            />

            <p className="text-xs text-gray-500 mt-2">
              Copy this offer and send it to
              the receiver.
            </p>

            <label className="block text-sm text-gray-400 mt-5 mb-2">
              Receiver Answer
            </label>

            <textarea
              value={answer}
              onChange={(e) =>
                setAnswer(e.target.value)
              }
              placeholder="Paste receiver answer here..."
              className="w-full h-32 bg-zinc-800 border border-zinc-700 rounded-xl p-3 text-xs outline-none"
            />

            <button
              onClick={applyAnswer}
              className="w-full mt-3 bg-blue-600 rounded-xl py-3 font-semibold"
            >
              Apply Answer
            </button>

            <button
              onClick={() =>
                fileInputRef.current?.click()
              }
              className="w-full mt-5 border border-zinc-700 rounded-xl py-3"
            >
              📁 Select File
            </button>

            <input
              ref={fileInputRef}
              type="file"
              onChange={selectFile}
              className="hidden"
            />

            {file && (
              <div className="mt-3 bg-zinc-800 rounded-xl p-4">
                <p className="font-medium truncate">
                  {file.name}
                </p>

                <p className="text-sm text-gray-400 mt-1">
                  {(file.size / 1024 / 1024).toFixed(2)} MB
                </p>
              </div>
            )}

            <button
              onClick={sendFile}
              className="w-full mt-3 bg-green-600 rounded-xl py-3 font-semibold"
            >
              🚀 Send File
            </button>
          </section>

          {/* RECEIVER */}

          <section className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6">

            <h2 className="text-xl font-bold mb-5">
              📥 Receiver
            </h2>

            <label className="block text-sm text-gray-400 mb-2">
              Sender Offer
            </label>

            <textarea
              value={offer}
              onChange={(e) =>
                setOffer(e.target.value)
              }
              placeholder="Paste sender offer here..."
              className="w-full h-40 bg-zinc-800 border border-zinc-700 rounded-xl p-3 text-xs outline-none"
            />

            <button
              onClick={createAnswer}
              className="w-full mt-3 bg-purple-600 rounded-xl py-3 font-semibold"
            >
              Create Answer
            </button>

            <label className="block text-sm text-gray-400 mt-5 mb-2">
              Your Answer
            </label>

            <textarea
              value={answer}
              readOnly
              placeholder="Your answer will appear here..."
              className="w-full h-40 bg-zinc-800 border border-zinc-700 rounded-xl p-3 text-xs outline-none"
            />

            <div className="mt-8 bg-zinc-800 rounded-2xl p-6 text-center">
              <div className="text-4xl mb-3">
                📥
              </div>

              <p className="font-semibold">
                Waiting for file...
              </p>

              <p className="text-sm text-gray-500 mt-2">
                Received files download automatically.
              </p>
            </div>
          </section>
        </div>

        {/* STATUS */}

        <section className="mt-6 bg-zinc-900 border border-zinc-800 rounded-2xl p-5">

          <div className="flex justify-between mb-3">
            <span className="text-gray-400">
              Status
            </span>

            <span>{status}</span>
          </div>

          <div className="w-full h-3 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all"
              style={{
                width: `${progress}%`,
              }}
            />
          </div>

          <div className="text-right text-sm text-gray-500 mt-2">
            {progress}%
          </div>

          <button
            onClick={reset}
            className="w-full mt-5 border border-red-900 text-red-400 rounded-xl py-3"
          >
            Reset Connection
          </button>
        </section>

        <p className="text-center text-xs text-gray-600 mt-8">
          🔒 WebRTC encrypted connection •
          ☁️ No cloud file storage
        </p>

      </div>
    </main>
  );
}