#include "tx.hpp"
#include <iostream>
#include <cstring>
#include <chrono>
#include <cstdio>
#ifndef _WIN32
#include <termios.h>
#endif
using namespace talva;
namespace {
#ifdef _WIN32
using Arg=wchar_t;
bool graphical=false;
bool dialog_resource(){
    return FindResourceW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(100),MAKEINTRESOURCEW(5))!=nullptr;
}
#else
using Arg=char;
#endif
struct Pass {
    Secret<257> mem;
    size_t len=0;
    const Byte* bytes() const {return mem.value.data();}
};
#ifdef _WIN32
std::wstring wide_ascii(const std::string& s){
    require(s.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-./:")==
        std::string::npos,"invalid dialog label");
    return std::wstring(s.begin(),s.end());
}
std::string protocol_ascii(const wchar_t* s){
    std::string out;
    for(;*s;++s){require(*s>=32&&*s<=126&&out.size()<2048,"invalid protocol argument");out.push_back(static_cast<char>(*s));}
    return out;
}
void from_wide(Pass& pass,const wchar_t* buf,int n){
    if(n>0){
        const int size=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,buf,n,
            reinterpret_cast<char*>(pass.mem.value.data()),256,nullptr,nullptr);
        if(size>=12&&size<=256)pass.len=static_cast<size_t>(size);
    }
}
struct Prompt {Pass* pass;std::wstring text;};
INT_PTR CALLBACK password_dialog(HWND dialog,UINT message,WPARAM w,LPARAM l){
    if(message==WM_INITDIALOG){
        auto* prompt=reinterpret_cast<Prompt*>(l);
        SetWindowLongPtrW(dialog,DWLP_USER,l);
        SetDlgItemTextW(dialog,101,prompt->text.c_str());
        SendDlgItemMessageW(dialog,102,EM_SETLIMITTEXT,257,0);
        SetFocus(GetDlgItem(dialog,102));return FALSE;
    }
    if(message==WM_CLOSE || (message==WM_COMMAND&&LOWORD(w)==IDCANCEL)){
        SetDlgItemTextW(dialog,102,L"");EndDialog(dialog,IDCANCEL);return TRUE;
    }
    if(message==WM_COMMAND&&LOWORD(w)==IDOK){
        auto* prompt=reinterpret_cast<Prompt*>(GetWindowLongPtrW(dialog,DWLP_USER));
        wchar_t buf[258]{};
        const auto n=GetDlgItemTextW(dialog,102,buf,258);
        from_wide(*prompt->pass,buf,static_cast<int>(n));
        SecureZeroMemory(buf,sizeof buf);
        SetDlgItemTextW(dialog,102,L"");
        EndDialog(dialog,IDOK);return TRUE;
    }
    return FALSE;
}
#else
std::string protocol_ascii(const char* s){return s;}
#endif
void read_pass(Pass& p,const char* meaning){
#ifdef _WIN32
    if(graphical){
        Prompt prompt{&p,wide_ascii(meaning)};
        require(DialogBoxParamW(GetModuleHandleW(nullptr),MAKEINTRESOURCEW(100),nullptr,
            password_dialog,reinterpret_cast<LPARAM>(&prompt))==IDOK,"cancelled or password dialog unavailable");
        require(p.len>=12&&p.len<=256,"passphrase must have 12 to 256 UTF-8 bytes");
        return;
    }
    const HANDLE input=GetStdHandle(STD_INPUT_HANDLE);
    DWORD old=0,n=0;require(GetConsoleMode(input,&old)!=0,"native console required");
    require(SetConsoleMode(input,(old|ENABLE_LINE_INPUT)&~ENABLE_ECHO_INPUT)!=0);
    std::cerr<<meaning<<": "<<std::flush;
    wchar_t buf[260]{};
    const bool ok=ReadConsoleW(input,buf,259,&n,nullptr)!=0;
    const bool restored=SetConsoleMode(input,old)!=0;
    int size=0;
    if(ok&&restored&&n>0&&buf[n-1]==L'\n'){
        while(n&&(buf[n-1]==L'\n'||buf[n-1]==L'\r'))--n;
        size=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,buf,static_cast<int>(n),
          reinterpret_cast<char*>(p.mem.value.data()),256,nullptr,nullptr);
    }
    SecureZeroMemory(buf,sizeof buf);
    require(size>0,"invalid or overlong passphrase");p.len=static_cast<size_t>(size);
#else
    struct termios old{};require(tcgetattr(STDIN_FILENO,&old)==0,"native console required");
    auto current=old;current.c_lflag&=~ECHO;
    require(tcsetattr(STDIN_FILENO,TCSAFLUSH,&current)==0);
    std::cerr<<meaning<<": "<<std::flush;
    bool complete=false;
    while(p.len<257){
        Byte b=0;
        if(::read(STDIN_FILENO,&b,1)!=1)break;
        if(b=='\n'){complete=true;break;}
        p.mem.value[p.len++]=b;
    }
    require(tcsetattr(STDIN_FILENO,TCSAFLUSH,&old)==0);
    require(complete,"invalid or overlong passphrase");
#endif
    std::cerr<<"\n";
    require(p.len>=12&&p.len<=256,"passphrase must have 12 to 256 UTF-8 bytes");
}
void password_twice(Pass& p){
    read_pass(p,"New passphrase");
    Pass second;read_pass(second,"Repeat passphrase");
    require(p.len==second.len&&CRYPTO_memcmp(p.bytes(),second.bytes(),p.len)==0,"passphrases differ");
}
void identity(const std::string& id){
    std::cout<<id<<"\n"<<human_address(id)<<"\n";
}
int run(int argc,Arg** argv){
#ifdef _WIN32
    SetConsoleOutputCP(CP_UTF8);
    if(argc==2&&protocol_ascii(argv[1])=="--dialog-resource-test"){
        require(dialog_resource(),"password dialog resource missing");
        return 0;
    }
    if(argc>1&&protocol_ascii(argv[1])=="--dialog"){graphical=true;argc--;argv++;}
    require(OPENSSL_init_crypto(OPENSSL_INIT_NO_LOAD_CONFIG,nullptr)==1,"cannot initialize built-in cryptography");
#endif
    if(argc>1&&protocol_ascii(argv[1])=="--ka"){argc--;argv++;} // Legacy option; prompts are always English.
    if(argc<3){
        std::cerr<<"Talva Wallet / talva-devnet-1 / no production funds\n"
          <<"talva-wallet create FILE | inspect FILE | backup FILE BACKUP | recover BACKUP FILE\n"
          <<"talva-wallet approve FILE GENESIS_HEX BODY\n";
        return argc==1?0:2;
    }
    std::string cmd=protocol_ascii(argv[1]);const auto file=fs::path(argv[2]);
    Seed seed;
    if(cmd=="create"&&argc==3){
        Pass pass;password_twice(pass);
        random_bytes(seed.value.data(),32);
        identity(persist_verified(file,seed,pass.bytes(),pass.len));return 0;
    }
    require((cmd=="inspect"&&argc==3)||((cmd=="backup"||cmd=="recover")&&argc==4)||
      (cmd=="approve"&&argc==5),"invalid command");
    auto bytes=read_vault(file);
    if(cmd=="backup"||cmd=="recover"){
        // Obtain the destination password before decrypting the source.
        Pass fresh;password_twice(fresh);
        Pass original;read_pass(original,"Original passphrase");
        unseal(bytes,original.bytes(),original.len,seed);
        identity(persist_verified(fs::path(argv[3]),seed,fresh.bytes(),fresh.len));return 0;
    }
    Review r;
    if(cmd=="approve"){
        const std::string body=protocol_ascii(argv[4]);
        require(body.size()<=2048);
        // Full validation before asking the owner to unlock.
        size_t p=0;for(int i=0;i<6;i++){p=body.find(',',p);require(p!=body.npos);++p;}
        require(body.size()>=p+65);
        r=review(body,protocol_ascii(argv[3]),body.substr(p+1,64));
#ifdef _WIN32
        if(graphical){
            const auto review_text=r.describe();
            const auto prompt=std::wstring(review_text.begin(),review_text.end())+L"\nSign this exact devnet transaction?";
            require(MessageBoxW(nullptr,prompt.c_str(),L"Talva Wallet | Review transaction",
                MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING|MB_TASKMODAL)==IDYES,"cancelled");
        }else
#endif
        {
        std::cerr<<r.describe()<<"Confirm this exact action by typing SIGN"<<"\n> "<<std::flush;
        std::string line;std::getline(std::cin,line);require(line=="SIGN","cancelled");
        }
    }
    Pass pass;read_pass(pass,"Passphrase");
    const auto started=std::chrono::steady_clock::now();
    unseal(bytes,pass.bytes(),pass.len,seed);
    auto key=from_seed(seed);
    if(cmd=="inspect")identity(account(key));
    else{
        auto result=signed_wire(key,r);require(std::chrono::steady_clock::now()-started<std::chrono::seconds(30),"unlock timed out");
        std::cout<<result;
    }
    return 0; // single operation; no cached key or unlock service
}
}
#ifdef _WIN32
int wmain(int argc,Arg** argv){
#else
int main(int argc,Arg** argv){
#endif
    try{return run(argc,argv);}
    catch(const std::runtime_error& e){if(dynamic_cast<const fs::filesystem_error*>(&e))std::cerr<<"File operation failed\n";
        else std::cerr<<"Talva Wallet: "<<e.what()<<"\n";}
    catch(...){std::cerr<<"Talva Wallet: operation aborted\n";}
    return 1;
}
