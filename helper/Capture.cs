// Listening to the system sound with WASAPI loopback, as 48 kHz float stereo. Two taps:
//   process:  process loopback (ActivateAudioInterfaceAsync, VAD\Process_Loopback), everything but our own process tree. It may tap the
//             sound before Equalizer APO changes it (unproven: --feedback-test finds out on the user's machine).
//   endpoint: loopback of the default output device. That is after the effects, so Global.cs takes its own gain off the reading.
// Loopback sends no data while nothing plays, so silence is fed in by the clock; the tracker needs it to see where a track ends.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace Dreepy
{
    sealed class Tap
    {
        public const int SampleRate = 48000;
        public readonly string Kind; // "process" or "endpoint"
        public volatile bool Running;
        public volatile string Error;
        public volatile int Failures; // opens that failed in a row

        readonly Action<float[], int> onAudio; // interleaved stereo, frames
        Thread thread;
        volatile bool stopping;

        public Tap(string kind, Action<float[], int> onAudio) { Kind = kind; this.onAudio = onAudio; }

        public void Start()
        {
            thread = new Thread(Run) { IsBackground = true, Name = "dreepy-tap-" + Kind };
            thread.SetApartmentState(ApartmentState.MTA); // ActivateAudioInterfaceAsync completes on an MTA thread
            thread.Start();
        }

        public void Stop()
        {
            stopping = true;
            if (thread != null) thread.Join(3000);
            Running = false;
        }

        void Run()
        {
            while (!stopping)
            {
                try { Capture(); }
                catch (Exception e) { Error = e.Message; Failures++; }
                Running = false;
                for (var i = 0; i < 30 && !stopping; i++) Thread.Sleep(100); // a slow retry
            }
        }

        void Capture()
        {
            var startId = Audio.DefaultId();
            IAudioClient client = null;
            IAudioCaptureClient reader = null;
            AutoResetEvent ready = null;
            try
            {
                int hr = 0;
                foreach (var withEvent in new[] { true, false }) // some systems refuse the event with loopback: then poll
                {
                    client = Kind == "process" ? ActivateProcessLoopback() : ActivateEndpoint();
                    hr = Initialize(client, withEvent);
                    if (hr == 0)
                    {
                        if (withEvent)
                        {
                            ready = new AutoResetEvent(false);
                            hr = client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
                            if (hr != 0) throw new InvalidOperationException("SetEventHandle 0x" + hr.ToString("X8"));
                        }
                        break;
                    }
                    Marshal.ReleaseComObject(client);
                    client = null;
                }
                if (client == null) throw new InvalidOperationException("the audio client did not start (0x" + hr.ToString("X8") + ")");
                var iid = typeof(IAudioCaptureClient).GUID;
                object service;
                hr = client.GetService(ref iid, out service);
                if (hr != 0) throw new InvalidOperationException("GetService 0x" + hr.ToString("X8"));
                reader = (IAudioCaptureClient)service;
                hr = client.Start();
                if (hr != 0) throw new InvalidOperationException("Start 0x" + hr.ToString("X8"));
                Running = true;
                Error = null;
                Failures = 0;

                var buffer = new float[SampleRate / 2 * 2];
                var lastEnd = Stopwatch.StartNew(); // the time up to which the audio was handed on
                var lastDevice = Stopwatch.StartNew();
                while (!stopping)
                {
                    if (ready != null) ready.WaitOne(20); else Thread.Sleep(10);
                    var got = false;
                    uint size;
                    while (reader.GetNextPacketSize(out size) == 0 && size > 0)
                    {
                        IntPtr data;
                        uint frames, flags;
                        ulong dev, qpc;
                        if (reader.GetBuffer(out data, out frames, out flags, out dev, out qpc) != 0) break;
                        var n = (int)frames * 2;
                        if (n > buffer.Length) buffer = new float[n];
                        if ((flags & 2) != 0) Array.Clear(buffer, 0, n); else Marshal.Copy(data, buffer, 0, n);
                        reader.ReleaseBuffer(frames);
                        onAudio(buffer, (int)frames);
                        got = true;
                    }
                    if (got) lastEnd.Restart();
                    else if (lastEnd.ElapsedMilliseconds >= 120) // nothing plays: the clock says how much silence went by
                    {
                        var frames = (int)(lastEnd.Elapsed.TotalSeconds * SampleRate);
                        lastEnd.Restart();
                        for (var left = frames; left > 0;)
                        {
                            var c = Math.Min(left, buffer.Length / 2);
                            Array.Clear(buffer, 0, c * 2);
                            onAudio(buffer, c);
                            left -= c;
                        }
                    }
                    if (lastDevice.ElapsedMilliseconds >= 1000)
                    {
                        lastDevice.Restart();
                        if (Audio.DefaultId() != startId) return; // the output changed: start again on the new one
                    }
                }
            }
            finally
            {
                if (client != null) { try { client.Stop(); } catch (Exception) { } }
                if (reader != null) Marshal.ReleaseComObject(reader);
                if (client != null) Marshal.ReleaseComObject(client);
                if (ready != null) ready.Close();
            }
        }

        static int Initialize(IAudioClient client, bool withEvent)
        {
            var format = Marshal.AllocHGlobal(18); // WAVEFORMATEX: float, 2 channels, 48 kHz
            try
            {
                Marshal.WriteInt16(format, 0, 3);
                Marshal.WriteInt16(format, 2, 2);
                Marshal.WriteInt32(format, 4, SampleRate);
                Marshal.WriteInt32(format, 8, SampleRate * 8);
                Marshal.WriteInt16(format, 12, 8);
                Marshal.WriteInt16(format, 14, 32);
                Marshal.WriteInt16(format, 16, 0);
                // loopback, the event if wanted, and the system converts whatever the device runs at (rate, channels) to our format
                var flags = 0x00020000 | unchecked((int)0x80000000) | 0x08000000 | (withEvent ? 0x00040000 : 0);
                return client.Initialize(0, flags, 2000000, 0, format, IntPtr.Zero);
            }
            finally { Marshal.FreeHGlobal(format); }
        }

        static IAudioClient ActivateEndpoint()
        {
            object enumerator = null, client = null;
            IMMDevice device = null;
            try
            {
                enumerator = new DeviceEnumerator();
                var hr = ((IMMDeviceEnumerator)enumerator).GetDefaultAudioEndpoint(0, 1, out device);
                if (hr != 0) throw new InvalidOperationException("no output device (0x" + hr.ToString("X8") + ")");
                var iid = typeof(IAudioClient).GUID;
                hr = device.Activate(ref iid, 23, IntPtr.Zero, out client);
                if (hr != 0) throw new InvalidOperationException("the output cannot be listened to (0x" + hr.ToString("X8") + ")");
                return (IAudioClient)client;
            }
            finally
            {
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }

        static IAudioClient ActivateProcessLoopback()
        {
            var parameters = Marshal.AllocHGlobal(12); // AUDIOCLIENT_ACTIVATION_PARAMS: process loopback, our pid, exclude its tree
            var variant = Marshal.AllocHGlobal(8 + 2 * IntPtr.Size); // a PROPVARIANT of type VT_BLOB
            try
            {
                Marshal.WriteInt32(parameters, 0, 1);
                Marshal.WriteInt32(parameters, 4, Process.GetCurrentProcess().Id);
                Marshal.WriteInt32(parameters, 8, 1);
                for (var i = 0; i < 8 + 2 * IntPtr.Size; i++) Marshal.WriteByte(variant, i, 0);
                Marshal.WriteInt16(variant, 0, 0x41);
                Marshal.WriteInt32(variant, 8, 12);
                Marshal.WriteIntPtr(variant, 8 + IntPtr.Size, parameters);

                var done = new Completion();
                var iid = typeof(IAudioClient).GUID;
                IActivateAudioInterfaceAsyncOperation operation;
                var hr = ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, variant, done, out operation);
                if (hr != 0) throw new InvalidOperationException("process loopback is not available (0x" + hr.ToString("X8") + ")");
                if (!done.Finished.WaitOne(5000)) throw new TimeoutException("process loopback did not answer");
                if (done.Result != 0 || done.Client == null) throw new InvalidOperationException("process loopback did not start (0x" + done.Result.ToString("X8") + ")");
                return (IAudioClient)done.Client;
            }
            finally { Marshal.FreeHGlobal(variant); Marshal.FreeHGlobal(parameters); }
        }

        [DllImport("Mmdevapi.dll", ExactSpelling = true)]
        static extern int ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string deviceInterfacePath, ref Guid riid, IntPtr activationParams,
            IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation operation);
    }

    /// <summary>The handler ActivateAudioInterfaceAsync calls on one of its own threads. It must be agile (IAgileObject), or Windows refuses it.</summary>
    [ClassInterface(ClassInterfaceType.None)]
    sealed class Completion : IActivateAudioInterfaceCompletionHandler, IAgileObject
    {
        public readonly ManualResetEvent Finished = new ManualResetEvent(false);
        public int Result = unchecked((int)0x80004005);
        public object Client;

        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation)
        {
            try
            {
                int hr;
                object client;
                var call = operation.GetActivateResult(out hr, out client);
                Result = call != 0 ? call : hr;
                Client = client;
            }
            catch (Exception) { }
            finally { Finished.Set(); }
        }
    }

    [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAgileObject { }

    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IActivateAudioInterfaceCompletionHandler
    {
        void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation);
    }

    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IActivateAudioInterfaceAsyncOperation
    {
        [PreserveSig] int GetActivateResult(out int activateResult, [MarshalAs(UnmanagedType.IUnknown)] out object activatedInterface);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }
}
