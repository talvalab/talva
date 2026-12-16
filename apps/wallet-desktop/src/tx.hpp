#pragma once
#include "vault.hpp"
#include <cstdint>
#include <charconv>
#include <sstream>
namespace talva {
inline bool is_hex(const std::string& s,size_t n){
    return s.size()==n && s.find_first_not_of("0123456789abcdef")==s.npos;
}
inline std::string human_address(const std::string& id){
    require(is_hex(id,64));
    auto s="tlvdev1"+id;
    return s+hex(digest(Bytes(s.begin(),s.end()))).substr(0,10);
}
inline bool decimal(const std::string& s){
    return !s.empty() && (s=="0" || s[0]!='0') && s.find_first_not_of("0123456789")==s.npos;
}
inline uint64_t number(const std::string& s){
    require(decimal(s),"invalid decimal");
    uint64_t out=0;
    const auto r=std::from_chars(s.data(),s.data()+s.size(),out);
    require(r.ec==std::errc()&&r.ptr==s.data()+s.size(),"invalid uint64");
    return out;
}
inline std::string units(std::string n,size_t scale=18){
    if(n.size()<=scale)n.insert(0,scale+1-n.size(),'0');
    n.insert(n.size()-scale,".");
    while(n.back()=='0')n.pop_back();
    if(n.back()=='.')n.pop_back();
    return n;
}
struct Review {
    std::string body;
    std::array<std::string,19> f{};
    std::string describe()const{
        std::ostringstream out;
        out<<"TALVA  /  DEVNET ONLY  /  "<<f[2]<<"  /  "<<f[3]<<"\n"
           <<"Genesis: "<<f[4]<<"\n"
           <<"Action: "<<f[5]<<"\n"
           <<"Sender: "<<human_address(f[6])<<"\n"
           <<"ML-DSA-65  /  v1  /  nonce: "<<f[10]<<"\n";
        if(f[5]=="transfer")out<<"Recipient: "<<human_address(f[12])<<"\n";
        if(f[5]=="delegate"||f[5]=="undelegate")out<<"Validator: "<<f[12]<<"\n";
        out<<"Amount: "<<units(f[13])<<" TLV\n"
           <<"Gas limit: "<<f[15]<<"  /  1 atlv per gas  /  priority 0\n"
           <<"Maximum fee: "<<f[15]<<" atlv";
        if(f[5]=="register")out<<" (deducted from development faucet grant)";
        out<<"\n"<<"Base fee: "<<21000+4*(10530+body.size())<<" atlv";
        out<<"\n"<<"Last valid height: "<<f[11]<<"\n"
           <<"SHA-256: "<<hex(digest(Bytes(body.begin(),body.end())))<<"\n";
        return out.str();
    }
};
// Strict subset of protocol/transaction.md. Never sign unknown EVM intent.
inline Review review(std::string body,const std::string& genesis,const std::string& sender){
    require(body.size()<=2048 && body.size()>=2 && body[0]=='[' && body.back()==']');
    Review r;r.body=std::move(body);auto& f=r.f;size_t pos=1;
    for(size_t i=0;i<f.size();i++){
        require(pos<r.body.size()&&r.body[pos++]=='"');
        auto end=r.body.find('"',pos);require(end!=std::string::npos);
        f[i]=r.body.substr(pos,end-pos);
        require(f[i].find_first_not_of("0123456789abcdefghijklmnopqrstuvwxyz-")==std::string::npos);
        pos=end+1;require(pos<r.body.size()&&r.body[pos++]==(i==18?']':','));
    }
    require(pos==r.body.size());
    require(f[0]=="talva-tx"&&f[1]=="1"&&f[2]=="talva-devnet-1"&&f[3]=="771811"&&is_hex(f[4],64)&&f[4]==genesis,
        "unrecognized or mismatched network");
    require(is_hex(sender,64)&&f[6]==sender&&f[7]=="0x"+sender.substr(24)&&f[8]=="ml-dsa-65"&&f[9]=="1","wrong signer");
    const uint64_t nonce=number(f[10]);
    require(number(f[11])>0&&number(f[15])>=21000+4*(10530+r.body.size())&&number(f[15])<=10000000);
    require(f[16]=="1"&&f[17]=="0"&&f[18].empty(),"unsupported fees or sponsorship");
    require(decimal(f[13])&&f[13].size()<=(size_t)28,"value outside development supply");
    require(f[13].size()<28 || f[13]<="1000000000000000000000000000");
    const auto& kind=f[5];const bool normal=kind=="transfer"||kind=="delegate"||kind=="undelegate";
    require(kind!="evm-call","Token signing disabled until independently verified asset identity is available");
    require(f[14].empty());
    if(normal)require(nonce>0&&is_hex(f[12],64)&&f[13]!="0");
    else{
        require((kind=="register"&&!nonce)||((kind=="claim"||kind=="withdraw")&&nonce>0));
        require(f[12].empty()&&f[13]=="0");
    }
    return r;
}
inline std::string signed_wire(const Key& key,const Review& r){
    require(account(key)==r.f[6]);
    Bytes msg(r.body.begin(),r.body.end());const auto sig=sign_verified(key,msg);
    return "["+r.body+",\""+hex(public_key(key))+"\",\""+hex(sig)+"\"]";
}
}
