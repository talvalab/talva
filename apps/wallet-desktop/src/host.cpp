// Chrome Native Messaging. Public address release only. No vault path, password or signing method.
#include "tx.hpp"
#include <iostream>
#include <chrono>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
using namespace talva;
namespace {
struct Request{std::string nonce,origin;};
Request parse(const std::string& json,uint64_t now){
    require(json.size()>=55&&json.size()<400&&json.substr(0,4)=="\"v1|" &&json.back()=='"');
    auto nonce=json.substr(4,32);require(is_hex(nonce,32)&&json.at(36)=='|');
    auto end=json.find('|',37);require(end!=json.npos);
    auto expiry=number(json.substr(37,end-37));require(expiry>now&&expiry<=now+60);
    auto origin=json.substr(end+1,json.size()-end-2);
    const bool tls=origin.starts_with("https://");require(tls||origin.starts_with("http://127.0.0.1:"));
    const size_t start=tls?8:7;
    auto port=origin.find(':',start);
    if(port!=origin.npos){auto n=number(origin.substr(port+1));require(n>0&&n<=65535);}
    auto hostname=origin.substr(start,port-start);
    require(!hostname.empty()&&hostname.size()<=253&&hostname.front()!='.'&&hostname.back()!='.');
    require(hostname.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-.")==hostname.npos);
    require(hostname.find("..")==hostname.npos);
    return {nonce,origin};
}
#ifdef _WIN32
uint64_t now(){return std::chrono::duration_cast<std::chrono::seconds>(std::chrono::system_clock::now().time_since_epoch()).count();}
void reply(const std::string& text){
    const auto size=static_cast<uint32_t>(text.size());
    std::cout.write(reinterpret_cast<const char*>(&size),4);std::cout<<text<<std::flush;
}
#endif
}
int main(int argc,char** argv){
    try{
        if(argc==2&&std::string(argv[1])=="--self-test"){
            auto prefix="\"v1|"+std::string(32,'c')+"|";
            require(parse(prefix+"110|https://demo.example\"",100).origin=="https://demo.example");
            for(auto tail:{"101|http://example.com","110|https://abc@def","110|https://a/path","110|https://a:0","99|https://a"}){
                bool bad=false;
                try{parse(prefix+tail+"\"",100);}catch(...){bad=true;}
                require(bad);
            }return 0;
        }
#ifdef _WIN32
        require(argc>=2);
        _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
        wchar_t app[32768]{};auto n=GetEnvironmentVariableW(L"LOCALAPPDATA",app,32768);
        require(n>0&&n<32768);
        auto dir=fs::path(app)/"TalvaDevLink";
        std::ifstream config(dir/"account.txt");
        std::string caller,id;config>>caller>>id;
        require(caller.size()==32&&caller.find_first_not_of("abcdefghijklmnop")==caller.npos);
        require("chrome-extension://"+caller+"/"==argv[1]);
        auto address=human_address(id);
        uint32_t size=0;require(bool(std::cin.read(reinterpret_cast<char*>(&size),4))&&size>0&&size<400);
        std::string json(size,' ');require(bool(std::cin.read(json.data(),size)));
        auto req=parse(json,now());auto end=now()+60;
        auto marker=dir/"challenges"/req.nonce;
        HANDLE file=CreateFileW(marker.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
        require(file!=INVALID_HANDLE_VALUE);CloseHandle(file);
        auto msg="Share your PUBLIC development address once?\n\n"+req.origin+"\n\ntalva-devnet-1\n"+address+
            "\n\nThe site can link this address to your activity. No signature or persistent access.";
        auto answer=MessageBoxW(nullptr,std::wstring(msg.begin(),msg.end()).c_str(),L"Talva • Connect",MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION);
        if(answer!=IDYES||now()>=end){reply("null");return 0;}
        parse(json,now());
        reply("\"v1|"+req.nonce+"|"+req.origin+"|"+address+"\"");return 0;
#else
        return 1;
#endif
    }catch(...){return 1;}
}
