"""Per-test localhost CA and trust store. No device, public listener or OS trust change."""
import datetime as dt
import os
from pathlib import Path
import subprocess
import tempfile
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID

app=Path(__file__).resolve().parents[1]
jdk=Path(os.environ["JAVA_HOME"])/"bin"
now=dt.datetime.now(dt.timezone.utc)
def name(value):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,value)])
def cert(key, subject, issuer, private, ca):
    b=(x509.CertificateBuilder().subject_name(name(subject)).issuer_name(name(issuer))
       .public_key(key.public_key()).serial_number(x509.random_serial_number())
       .not_valid_before(now-dt.timedelta(minutes=5)).not_valid_after(now+dt.timedelta(hours=1))
       .add_extension(x509.BasicConstraints(ca=ca,path_length=None),critical=True))
    if not ca:
        b=b.add_extension(x509.SubjectAlternativeName([x509.DNSName('localhost')]),False)
        b=b.add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),False)
    return b.sign(private,hashes.SHA256()).public_bytes(serialization.Encoding.PEM)

with tempfile.TemporaryDirectory(prefix='desklink-https-') as folder:
    folder=Path(folder)
    ca,leaf=[rsa.generate_private_key(public_exponent=65537,key_size=2048) for _ in range(2)]
    root,chain,key,trust=[folder/f for f in ('root.pem','localhost.pem','localhost.key','trust.p12')]
    root.write_bytes(cert(ca,'Test CA','Test CA',ca,True))
    chain.write_bytes(cert(leaf,'localhost','Test CA',ca,False))
    key.write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    subprocess.run([jdk/'keytool.exe','-importcert','-noprompt','-alias','test','-file',root,
                    '-keystore',trust,'-storepass','fixture123'],check=True)
    env=dict(os.environ,NODE_EXTRA_CA_CERTS=str(root),DL_TEST_CERT=str(chain),
             DL_TEST_KEY=str(key),DL_TEST_TRUST=str(trust))
    subprocess.run([jdk/'javac.exe','-encoding','UTF-8','-cp','libs/core-3.5.3.jar','-d','build/interop',
                    'src/Wire.java','src/DirectLan.java','check/Interop.java'],check=True,cwd=app)
    subprocess.run([app.parent/'node_modules/node-win-x64/bin/node.exe','--dns-result-order=ipv4first',
                    'check/interop.mjs','--tls'],check=True,cwd=app,env=env,timeout=32)
