#pragma once
// TALVA • single-account, development-only key vault. No seed IPC.
#include <openssl/evp.h>
#include <openssl/rand.h>
#include <openssl/crypto.h>
#include <openssl/core_names.h>
#include <openssl/params.h>
#include <algorithm>
#include <array>
#include <climits>
#include <filesystem>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#else
#include <fcntl.h>
#include <unistd.h>
#endif
namespace talva {
using Byte=unsigned char;
using Bytes=std::vector<Byte>;
namespace fs=std::filesystem;
template<size_t N> struct Secret {
    std::array<Byte,N> value{};
    Secret()=default;
    Secret(const Secret&)=delete;
    Secret& operator=(const Secret&)=delete;
    ~Secret(){OPENSSL_cleanse(value.data(),N);}
};
using Seed=Secret<32>;
using Key=std::unique_ptr<EVP_PKEY,decltype(&EVP_PKEY_free)>;
using Pctx=std::unique_ptr<EVP_PKEY_CTX,decltype(&EVP_PKEY_CTX_free)>;
using Cipher=std::unique_ptr<EVP_CIPHER_CTX,decltype(&EVP_CIPHER_CTX_free)>;
using Sig=std::unique_ptr<EVP_SIGNATURE,decltype(&EVP_SIGNATURE_free)>;
inline void require(bool condition,const char* msg="operation rejected"){
    if(!condition) throw std::runtime_error(msg);
}
inline void random_bytes(Byte* out,int n){require(RAND_priv_bytes(out,n)==1,"entropy unavailable");}
inline std::string hex(const Byte* p,size_t n){
    static const char* alphabet="0123456789abcdef";
    std::string out; out.reserve(n*2);
    for(size_t i=0;i<n;i++){out+=alphabet[p[i]>>4];out+=alphabet[p[i]&15];}
    return out;
}
inline std::string hex(const Bytes& b){return hex(b.data(),b.size());}
inline Bytes digest(const Bytes& input){
    Bytes b(32);unsigned n=0;
    require(EVP_Digest(input.data(),input.size(),b.data(),&n,EVP_sha256(),nullptr)==1 && n==32);
    return b;
}
inline Key from_seed(Seed& seed){
    Pctx ctx(EVP_PKEY_CTX_new_from_name(nullptr,"ML-DSA-65",nullptr),EVP_PKEY_CTX_free);
    require(ctx && EVP_PKEY_fromdata_init(ctx.get())==1,"ML-DSA-65 unavailable");
    OSSL_PARAM params[]={
        OSSL_PARAM_construct_octet_string(OSSL_PKEY_PARAM_ML_DSA_SEED,seed.value.data(),32),
        OSSL_PARAM_construct_end()
    };
    EVP_PKEY* raw=nullptr;
    require(EVP_PKEY_fromdata(ctx.get(),&raw,EVP_PKEY_KEYPAIR,params)==1,"ML-DSA-65 import failed");
    return Key(raw,EVP_PKEY_free);
}
inline Bytes public_key(const Key& key){
    size_t n=0;Bytes pub(1952);
    require(EVP_PKEY_is_a(key.get(),"ML-DSA-65")==1);
    require(EVP_PKEY_get_octet_string_param(key.get(),OSSL_PKEY_PARAM_PUB_KEY,pub.data(),pub.size(),&n)==1 && n==1952);
    return pub;
}
inline std::string account(const Key& key){
    constexpr char prefix[]="TALVA/account/v1";
    Bytes data(prefix,prefix+sizeof(prefix));
    auto pub=public_key(key);
    data.insert(data.end(),pub.begin(),pub.end());
    return hex(digest(data));
}
// Caller is exclusively trusted native confirmation code or a separate test.
inline Bytes sign_verified(const Key& key,const Bytes& message){
    require(!message.empty() && message.size()<=16384);
    Sig alg(EVP_SIGNATURE_fetch(nullptr,"ML-DSA-65",nullptr),EVP_SIGNATURE_free);
    Pctx s(EVP_PKEY_CTX_new_from_pkey(nullptr,key.get(),nullptr),EVP_PKEY_CTX_free);
    Pctx v(EVP_PKEY_CTX_new_from_pkey(nullptr,key.get(),nullptr),EVP_PKEY_CTX_free);
    require(alg && s && v && EVP_PKEY_is_a(key.get(),"ML-DSA-65")==1);
    require(EVP_PKEY_sign_message_init(s.get(),alg.get(),nullptr)==1);
    Bytes out(3309);size_t n=out.size();
    require(EVP_PKEY_sign(s.get(),out.data(),&n,message.data(),message.size())==1 && n==3309);
    require(EVP_PKEY_verify_message_init(v.get(),alg.get(),nullptr)==1);
    require(EVP_PKEY_verify(v.get(),out.data(),out.size(),message.data(),message.size())==1);
    return out;
}
// Entire header is authenticated and has no attacker-selected KDF costs.
constexpr std::array<Byte,8> magic{'T','L','V','D',1,1,1,1};
constexpr size_t header_len=8+16+12, vault_len=header_len+32+16;
inline void derive(const Byte* pass,size_t n,const Byte* salt,Seed& out){
    require(n>=12 && n<=256,"passphrase must be 12 to 256 UTF-8 bytes");
    require(EVP_PBE_scrypt(reinterpret_cast<const char*>(pass),n,salt,16,131072,8,1,256ULL<<20,out.value.data(),32)==1,
        "scrypt failed");
}
inline Bytes seal(const Seed& seed,const Byte* pass,size_t n){
    Bytes out(vault_len);
    std::copy(magic.begin(),magic.end(),out.begin());
    random_bytes(out.data()+8,28);
    Seed k;derive(pass,n,out.data()+8,k);
    Cipher c(EVP_CIPHER_CTX_new(),EVP_CIPHER_CTX_free);
    int l=0;
    require(c && EVP_EncryptInit_ex(c.get(),EVP_aes_256_gcm(),nullptr,k.value.data(),out.data()+24)==1);
    require(EVP_EncryptUpdate(c.get(),nullptr,&l,out.data(),header_len)==1);
    require(EVP_EncryptUpdate(c.get(),out.data()+header_len,&l,seed.value.data(),32)==1 && l==32);
    require(EVP_EncryptFinal_ex(c.get(),out.data()+header_len+32,&l)==1 && !l);
    require(EVP_CIPHER_CTX_ctrl(c.get(),EVP_CTRL_GCM_GET_TAG,16,out.data()+header_len+32)==1);
    return out;
}
inline void unseal(const Bytes& in,const Byte* pass,size_t n,Seed& result){
    require(in.size()==vault_len && std::equal(magic.begin(),magic.end(),in.begin()),"invalid or unsupported backup");
    Seed tmp,k;derive(pass,n,in.data()+8,k);
    Cipher c(EVP_CIPHER_CTX_new(),EVP_CIPHER_CTX_free);
    int l=0;
    require(c && EVP_DecryptInit_ex(c.get(),EVP_aes_256_gcm(),nullptr,k.value.data(),in.data()+24)==1);
    require(EVP_DecryptUpdate(c.get(),nullptr,&l,in.data(),header_len)==1);
    require(EVP_DecryptUpdate(c.get(),tmp.value.data(),&l,in.data()+header_len,32)==1 && l==32);
    require(EVP_CIPHER_CTX_ctrl(c.get(),EVP_CTRL_GCM_SET_TAG,16,const_cast<Byte*>(in.data()+header_len+32))==1);
    Byte end[16]{};
    require(EVP_DecryptFinal_ex(c.get(),end,&l)==1 && !l,"incorrect passphrase or backup modified");
    std::copy(tmp.value.begin(),tmp.value.end(),result.value.begin());
}
inline Bytes read_vault(const fs::path& p){
    require(fs::is_regular_file(fs::symlink_status(p)) && fs::file_size(p)==vault_len,"expected a regular 84-byte vault");
    std::ifstream f(p,std::ios::binary);
    Bytes b(vault_len);f.read(reinterpret_cast<char*>(b.data()),b.size());
    require(f.good() && f.peek()==EOF,"cannot read vault");return b;
}
inline void write_new(const fs::path& p,const Bytes& b){
    require(!b.empty());
#ifdef _WIN32
    auto h=CreateFileW(p.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    require(h!=INVALID_HANDLE_VALUE,"cannot create file; never overwrite an existing file");
    DWORD wrote=0;
    bool ok=WriteFile(h,b.data(),static_cast<DWORD>(b.size()),&wrote,nullptr) && wrote==b.size() && FlushFileBuffers(h);
    ok=CloseHandle(h) && ok;
#else
    int fd=open(p.c_str(),O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC,0600);
    require(fd>=0,"cannot create file; never overwrite an existing file");
    bool ok=write(fd,b.data(),b.size())==static_cast<ssize_t>(b.size()) && fsync(fd)==0;
    ok=close(fd)==0 && ok;
    if(ok){
        const auto parent=p.has_parent_path()?p.parent_path():fs::path(".");
        const int dir=open(parent.c_str(),O_RDONLY|O_DIRECTORY|O_CLOEXEC);
        if(dir<0)ok=false;
        else{
            ok=fsync(dir)==0;
            ok=close(dir)==0 && ok;
        }
    }
#endif
    require(ok,"write failed; output invalid, keep original");
}
inline std::string persist_verified(const fs::path& path,Seed& seed,const Byte* pass,size_t n){
    const auto before=account(from_seed(seed));
    write_new(path,seal(seed,pass,n));
    Seed check;unseal(read_vault(path),pass,n,check);
    require(account(from_seed(check))==before,"backup verification failed");
    return before;
}
}
